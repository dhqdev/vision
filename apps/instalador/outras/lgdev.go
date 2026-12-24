package outras

import (
	"bufio"
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"regexp"
	"strings"
	"sync/atomic"
	"time"

	"golang.org/x/crypto/ssh"
)

// Instalar na LG pelo modo desenvolvedor: a pessoa liga "Dev Mode Status" e "Key Server"
// no app Developer Mode da TV e digita aqui a Passphrase da tela. O resto é o que as
// ferramentas da LG (ares-novacom, ares-install) fazem.

var (
	// ErrSemModoDev: o SSH do modo desenvolvedor não respondeu.
	ErrSemModoDev = errors.New("o modo desenvolvedor da TV não respondeu")
	// ErrSemChave: o "Key Server" está desligado.
	ErrSemChave = errors.New("a TV não entregou a chave")
	// ErrFrase: a Passphrase não abre a chave.
	ErrFrase = errors.New("a Passphrase não confere")
)

const (
	pastaLG   = "/media/developer/temp"
	arquivoLG = pastaLG + "/vision-tv.ipk"
	luna      = "/usr/bin/luna-send-pub"
)

// ChaveLG é a chave que a TV deu, para as próximas vezes.
type ChaveLG struct {
	Chave string `json:"chave"`
	Frase string `json:"frase"`
}

// EnderecosLG: onde ficam o SSH e o Key Server (nos testes, outras portas).
type EnderecosLG struct{ SSH, Chave string }

// PadraoLG são as portas do modo desenvolvedor.
func PadraoLG(ip string) EnderecosLG {
	return EnderecosLG{SSH: net.JoinHostPort(ip, "9922"), Chave: "http://" + net.JoinHostPort(ip, "9991") + "/webos_rsa"}
}

// InstalarLG manda o .ipk, instala, abre e renova o modo desenvolvedor.
func InstalarLG(ctx context.Context, onde EnderecosLG, ipk []byte, frase string, guardada *ChaveLG, avisar func(passo string)) (*ChaveLG, error) {
	if len(ipk) == 0 {
		return nil, errors.New("o app da LG não veio neste instalador")
	}
	c, chave, err := entrarLG(ctx, onde, strings.TrimSpace(frase), guardada)
	if err != nil {
		return nil, err
	}
	defer c.Close()
	parar := context.AfterFunc(ctx, func() { c.Close() })
	defer parar()

	avisar("enviando")
	if s, err := rodarLG(c, "/bin/mkdir -p "+pastaLG+" 2>/dev/null; /bin/cat > "+arquivoLG, ipk, 2*time.Minute); err != nil {
		return chave, fmt.Errorf("não deu para gravar o app na TV: %w %s", err, s)
	}
	avisar("instalando")
	err = instalarLG(c)
	_, _ = rodarLG(c, "/bin/rm -f "+arquivoLG, nil, 15*time.Second)
	if err != nil {
		return chave, err
	}
	avisar("abrindo")
	_, _ = rodarLG(c, luna+` -n 1 luna://com.webos.applicationManager/launch '{"id":"`+AppLG+`"}'`, nil, 20*time.Second)
	_ = renovarLG(ctx, c) // sem isso a TV desliga o modo desenvolvedor (e apaga o app) em 40 dias
	return chave, nil
}

func entrarLG(ctx context.Context, onde EnderecosLG, frase string, guardada *ChaveLG) (*ssh.Client, *ChaveLG, error) {
	if guardada != nil && (frase == "" || frase == guardada.Frase) {
		if s, err := abrirChaveLG(guardada.Chave, guardada.Frase); err == nil {
			c, err := sshLG(ctx, onde.SSH, s)
			if err == nil {
				return c, guardada, nil
			}
			if errors.Is(err, ErrSemModoDev) {
				return nil, nil, err
			}
			frase = cmp.Or(frase, guardada.Frase)
		}
	}
	if frase == "" {
		return nil, nil, ErrFrase
	}
	texto, err := buscarChaveLG(ctx, onde.Chave)
	if err != nil {
		return nil, nil, err
	}
	s, err := abrirChaveLG(texto, frase)
	if err != nil {
		return nil, nil, err
	}
	c, err := sshLG(ctx, onde.SSH, s)
	if err != nil {
		return nil, nil, err
	}
	return c, &ChaveLG{Chave: texto, Frase: frase}, nil
}

func buscarChaveLG(ctx context.Context, endereco string) (string, error) {
	ctx, fim := context.WithTimeout(ctx, 8*time.Second)
	defer fim()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endereco, nil)
	if err != nil {
		return "", err
	}
	r, err := (&http.Client{Transport: &http.Transport{Proxy: nil}}).Do(req)
	if err != nil {
		return "", ErrSemChave
	}
	defer r.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(r.Body, 64<<10))
	if r.StatusCode != http.StatusOK || !bytes.Contains(b, []byte("PRIVATE KEY")) {
		return "", ErrSemChave
	}
	return string(b), nil
}

func abrirChaveLG(texto, frase string) (ssh.Signer, error) {
	s, err := ssh.ParsePrivateKeyWithPassphrase([]byte(texto), []byte(frase))
	if err != nil {
		return nil, ErrFrase
	}
	if a, ok := s.(ssh.AlgorithmSigner); ok {
		// O SSH das TVs é antigo: a maioria só conhece "ssh-rsa" (SHA-1).
		if m, err := ssh.NewSignerWithAlgorithms(a, []string{ssh.KeyAlgoRSASHA256, ssh.KeyAlgoRSASHA512, ssh.KeyAlgoRSA}); err == nil {
			return m, nil
		}
	}
	return s, nil
}

func sshLG(ctx context.Context, endereco string, s ssh.Signer) (*ssh.Client, error) {
	conf := &ssh.ClientConfig{
		User: "prisoner", Auth: []ssh.AuthMethod{ssh.PublicKeys(s)}, Timeout: 12 * time.Second,
		// A chave do SSH da TV muda a cada vez que o modo desenvolvedor é ligado.
		HostKeyCallback:   ssh.InsecureIgnoreHostKey(), //nolint:gosec
		HostKeyAlgorithms: append(ssh.SupportedAlgorithms().HostKeys, ssh.KeyAlgoRSA),
	}
	conf.KeyExchanges = append(ssh.SupportedAlgorithms().KeyExchanges, ssh.InsecureKeyExchangeDH14SHA1, ssh.InsecureKeyExchangeDH1SHA1, ssh.InsecureKeyExchangeDHGEXSHA1)
	conf.Ciphers = append(ssh.SupportedAlgorithms().Ciphers, ssh.InsecureCipherAES128CBC)
	conf.MACs = append(ssh.SupportedAlgorithms().MACs, ssh.HMACSHA1)
	t, err := (&net.Dialer{Timeout: 8 * time.Second}).DialContext(ctx, "tcp", endereco)
	if err != nil {
		return nil, ErrSemModoDev
	}
	_ = t.SetDeadline(time.Now().Add(20 * time.Second))
	c, canais, pedidos, err := ssh.NewClientConn(t, endereco, conf)
	if err != nil {
		t.Close()
		return nil, fmt.Errorf("a TV recusou a chave: %w", err)
	}
	_ = t.SetDeadline(time.Time{})
	return ssh.NewClient(c, canais, pedidos), nil
}

func rodarLG(c *ssh.Client, comando string, entrada []byte, limite time.Duration) (string, error) {
	s, err := c.NewSession()
	if err != nil {
		return "", err
	}
	defer s.Close()
	relogio := time.AfterFunc(limite, func() { s.Close() })
	defer relogio.Stop()
	if entrada != nil {
		s.Stdin = bytes.NewReader(entrada)
	} else if _, err := s.StdinPipe(); err != nil { // aberta até o fim: ver instalarLG
		return "", err
	}
	b, err := s.CombinedOutput(comando)
	var semCodigo *ssh.ExitMissingError
	if errors.As(err, &semCodigo) {
		err = nil // as TVs nem sempre dizem com que código o comando terminou
	}
	return strings.TrimSpace(string(b)), err
}

// instalarLG acompanha o instalador da TV, que escreve uma linha de JSON a cada passo.
//
// O "luna-send -i" termina quando a entrada dele fecha, mesmo no meio da instalação. Sem
// StdinPipe, o pacote ssh fecha a entrada assim que o comando começa, e a TV não chegava a
// instalar: por isso ela fica aberta até o veredito (o ares-install da LG faz igual).
func instalarLG(c *ssh.Client) error {
	s, err := c.NewSession()
	if err != nil {
		return err
	}
	defer s.Close()
	entrada, err := s.StdinPipe()
	if err != nil {
		return err
	}
	defer entrada.Close()
	saida, err := s.StdoutPipe()
	if err != nil {
		return err
	}
	var demorou atomic.Bool
	relogio := time.AfterFunc(4*time.Minute, func() { demorou.Store(true); s.Close() })
	defer relogio.Stop()
	if err := s.Start(luna + ` -i luna://com.webos.appInstallService/dev/install '{"id":"com.ares.defaultName","ipkUrl":"` + arquivoLG + `","subscribe":true}' 2>&1`); err != nil {
		return err
	}
	l := bufio.NewScanner(saida)
	l.Buffer(nil, 1<<20)
	ultima := "" // o que a TV disse antes de parar, para a tela de erro
	for l.Scan() {
		if fim, err := vereditoLG(l.Text()); fim {
			return err
		}
		ultima = cmp.Or(strings.TrimSpace(l.Text()), ultima)
	}
	motivo := "a TV parou de responder no meio da instalação"
	if demorou.Load() {
		motivo = "a TV demorou demais para instalar"
	}
	if ultima != "" {
		motivo += ": " + ultima
	}
	return errors.New(motivo)
}

func vereditoLG(linha string) (fim bool, err error) {
	var v struct {
		ReturnValue *bool  `json:"returnValue"`
		ErrorText   string `json:"errorText"`
		Details     struct{ State, Reason string }
	}
	if json.Unmarshal([]byte(strings.TrimSpace(linha)), &v) != nil {
		return false, nil
	}
	estado := strings.ToLower(v.Details.State)
	switch {
	case (v.ReturnValue != nil && !*v.ReturnValue) || strings.Contains(estado, "failed"):
		return true, fmt.Errorf("a TV não instalou o app: %s", cmp.Or(v.Details.Reason, v.ErrorText, v.Details.State))
	case strings.Contains(estado, "installed"):
		return true, nil
	}
	return false, nil
}

var fichaLG = regexp.MustCompile(`^[A-Za-z0-9_.-]{8,256}$`)

// renovarLG faz o mesmo que o botão "Extend" do app da LG: mais 1000 horas de modo desenvolvedor.
func renovarLG(ctx context.Context, c *ssh.Client) error {
	ficha, err := rodarLG(c, "cat /var/luna/preferences/devmode_enabled", nil, 15*time.Second)
	if err != nil || !fichaLG.MatchString(ficha) {
		return errors.New("a TV não deu o código do modo desenvolvedor")
	}
	ctx, fim := context.WithTimeout(ctx, 12*time.Second)
	defer fim()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://developer.lge.com/secure/ResetDevModeSession.dev?sessionToken="+ficha, nil)
	if err != nil {
		return err
	}
	r, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer r.Body.Close()
	return nil
}
