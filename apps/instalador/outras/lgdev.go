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
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"golang.org/x/crypto/ssh"
)

// Instalar na LG pelo modo desenvolvedor: a pessoa liga "Dev Mode Status" e "Key Server"
// no app Developer Mode da TV e digita aqui a Passphrase da tela. O resto é o que as
// ferramentas da LG (ares-novacom, ares-install) fazem, com mais paciência: as TVs de 2014 a
// 2019 são lentas, derrubam a conexão no meio e nem sempre contam que terminaram.

var (
	// ErrSemModoDev: o SSH do modo desenvolvedor não respondeu.
	ErrSemModoDev = errors.New("o modo desenvolvedor da TV não respondeu")
	// ErrSemChave: o "Key Server" está desligado.
	ErrSemChave = errors.New("a TV não entregou a chave")
	// ErrFrase: a Passphrase não abre a chave.
	ErrFrase = errors.New("a Passphrase não confere")
	// ErrSemEspaco: a TV está cheia.
	ErrSemEspaco = errors.New("a TV está sem espaço")
)

const (
	pastaLG   = "/media/developer/temp"
	arquivoLG = pastaLG + "/vision-tv.ipk"
	luna      = "/usr/bin/luna-send-pub"
	servicoLG = AppLG + ".service" // a ponte (apps/webos/servico)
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

// PedidoLG é o que a instalação precisa.
type PedidoLG struct {
	Onde     EnderecosLG
	Ipk      []byte
	Versao   string             // a do app que vai
	Frase    string             // a Passphrase da tela da TV ("": a guardada)
	Guardada *ChaveLG           // de uma instalação anterior
	Passo    func(nome string)  // o que está acontecendo, para a tela
	Contar   func(linha string) // o que aconteceu, para o registro (sem a Passphrase nem a ficha)
}

// ResultadoLG é o que a instalação descobriu.
type ResultadoLG struct {
	Chave *ChaveLG
	// Site diz se a TV chega no Vision: "ok", o motivo de não chegar (internet, data,
	// certificado, fora: apps/webos/servico/ponte.js) ou "", se ela não contou.
	Site string
}

// Quanto esperar entre uma tentativa e outra, e o app aparecer na tela (menos, nos testes).
var folegoLG = 2500 * time.Millisecond

type instalacaoLG struct {
	PedidoLG
	ctx    context.Context
	chave  *ChaveLG
	ficha  string
	mu     sync.Mutex // guarda a conexão: ela é trocada quando cai
	c      *ssh.Client
	fechou bool
}

// InstalarLG manda o .ipk, instala, abre, confere se a TV chega no Vision e renova o modo desenvolvedor.
func InstalarLG(ctx context.Context, p PedidoLG) (ResultadoLG, error) {
	if len(p.Ipk) == 0 {
		return ResultadoLG{}, errors.New("o app da LG não veio neste instalador")
	}
	if p.Passo == nil {
		p.Passo = func(string) {}
	}
	if p.Contar == nil {
		p.Contar = func(string) {}
	}
	p.Frase = strings.TrimSpace(p.Frase)
	i := &instalacaoLG{PedidoLG: p, ctx: ctx}
	defer i.fechar()
	parar := context.AfterFunc(ctx, i.fechar)
	defer parar()
	if err := i.entrar(); err != nil {
		return ResultadoLG{}, err
	}
	r := ResultadoLG{Chave: i.chave}
	i.quem()

	i.Passo("enviando")
	if err := i.mandar(); err != nil {
		return r, err
	}
	i.Passo("instalando")
	err := i.instalar()
	_, _ = i.rodar("/bin/rm -f "+arquivoLG, nil, 15*time.Second)
	if err != nil {
		return r, err
	}
	i.Passo("abrindo")
	i.pegarFicha()
	i.abrir()
	r.Site = i.conferir()
	// Sem renovar, a TV desliga o modo desenvolvedor (e apaga o app) em 40 dias.
	if err := renovarLG(ctx, i.ficha); err != nil {
		i.contar("não renovei o modo desenvolvedor: %v", err)
	}
	return r, nil
}

// contar escreve no registro, sem nada que abra a TV.
func (i *instalacaoLG) contar(f string, a ...any) {
	s := fmt.Sprintf(f, a...)
	for _, segredo := range []string{i.Frase, i.ficha} {
		if len(segredo) > 3 {
			s = strings.ReplaceAll(s, segredo, "•••")
		}
	}
	i.Contar(s)
}

func (i *instalacaoLG) esperar(d time.Duration) {
	select {
	case <-time.After(d):
	case <-i.ctx.Done():
	}
}

/* ───────────── Entrar ───────────── */

func (i *instalacaoLG) fechar() {
	i.mu.Lock()
	defer i.mu.Unlock()
	i.fechou = true
	if i.c != nil {
		i.c.Close()
	}
}

func (i *instalacaoLG) usar(c *ssh.Client) {
	i.mu.Lock()
	defer i.mu.Unlock()
	if i.c != nil {
		i.c.Close()
	}
	if i.c = c; i.fechou {
		c.Close()
	}
}

func (i *instalacaoLG) entrar() error {
	frase := i.Frase
	if g := i.Guardada; g != nil && (frase == "" || frase == g.Frase) {
		if s, _, err := abrirChaveLG(g.Chave, g.Frase); err == nil {
			c, err := i.ssh(s)
			if err == nil {
				i.contar("entrei com a chave guardada")
				i.chave = g
				i.usar(c)
				return nil
			}
			if errors.Is(err, ErrSemModoDev) {
				return err
			}
			i.contar("a chave guardada não serve mais: %v", err)
		}
		frase = cmp.Or(frase, g.Frase)
	}
	if frase == "" {
		return ErrFrase
	}
	texto, err := i.buscarChave()
	if err != nil {
		return err
	}
	s, certa, err := abrirChaveLG(texto, frase)
	if err != nil {
		i.contar("a chave da TV não abre com a Passphrase digitada (%d letras)", len(frase))
		return err
	}
	i.Frase = certa // para o registro também esconder a certa
	c, err := i.ssh(s)
	if err != nil {
		return err
	}
	i.chave = &ChaveLG{Chave: texto, Frase: certa}
	i.usar(c)
	return nil
}

// buscarChave pede a chave ao Key Server, que às vezes demora a acordar.
func (i *instalacaoLG) buscarChave() (string, error) {
	var texto string
	err := ErrSemChave
	for n := 0; n < 3 && err != nil && i.ctx.Err() == nil; n++ {
		if n > 0 {
			i.esperar(folegoLG / 4)
		}
		if texto, err = buscarChaveLG(i.ctx, i.Onde.Chave); err != nil {
			i.contar("Key Server: %v", err)
		}
	}
	if err != nil {
		return "", ErrSemChave
	}
	return texto, nil
}

func buscarChaveLG(ctx context.Context, endereco string) (string, error) {
	ctx, fim := context.WithTimeout(ctx, 8*time.Second)
	defer fim()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endereco, nil)
	if err != nil {
		return "", err
	}
	r, err := (&http.Client{Transport: &http.Transport{Proxy: nil, DisableKeepAlives: true}}).Do(req)
	if err != nil {
		return "", errors.New("não respondeu")
	}
	defer r.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(r.Body, 64<<10))
	if r.StatusCode != http.StatusOK || !bytes.Contains(b, []byte("PRIVATE KEY")) {
		return "", fmt.Errorf("respondeu %d, sem a chave", r.StatusCode)
	}
	return string(b), nil
}

// abrirChaveLG destranca a chave com a Passphrase, mesmo copiada com um engano comum: o que
// confere é a chave que a própria TV acabou de dar. Devolve também a Passphrase certa.
func abrirChaveLG(texto, frase string) (ssh.Signer, string, error) {
	fim := time.Now().Add(8 * time.Second)
	for n, f := range frasesParecidas(frase) {
		if n > 3 && time.Now().After(fim) {
			break // chave de TV nova, lenta de abrir: não dá para tentar todas
		}
		s, err := ssh.ParsePrivateKeyWithPassphrase([]byte(texto), []byte(f))
		if err != nil {
			continue
		}
		if a, ok := s.(ssh.AlgorithmSigner); ok {
			// O SSH das TVs é antigo: a maioria só conhece "ssh-rsa" (SHA-1).
			if m, err := ssh.NewSignerWithAlgorithms(a, []string{ssh.KeyAlgoRSASHA256, ssh.KeyAlgoRSASHA512, ssh.KeyAlgoRSA}); err == nil {
				return m, f, nil
			}
		}
		return s, f, nil
	}
	return nil, "", ErrFrase
}

// parecidas é o que se troca ao copiar da tela da TV para o computador.
var parecidas = []string{"0Oo", "1Il", "5Ss", "8B", "2Zz", "6Gb", "9gq"}

// frasesParecidas começa pela que foi digitada; depois, maiúsculas, minúsculas e as letras parecidas.
func frasesParecidas(frase string) []string {
	frase = strings.NewReplacer(" ", "", "-", "", ".", "").Replace(frase)
	l := []string{frase, strings.ToUpper(frase), strings.ToLower(frase)}
	if len(frase) > 8 {
		return l
	}
	monta := []string{""}
	for _, letra := range strings.Split(frase, "") {
		op := []string{letra}
		junta := func(s string) {
			if s != "" && !slices.Contains(op, s) {
				op = append(op, s)
			}
		}
		junta(strings.ToUpper(letra))
		junta(strings.ToLower(letra))
		for _, g := range parecidas {
			if strings.Contains(g, letra) || strings.Contains(g, strings.ToUpper(letra)) {
				for _, x := range strings.Split(g, "") {
					junta(x)
				}
			}
		}
		if len(monta)*len(op) > 20000 {
			return l
		}
		var mais []string
		for _, m := range monta {
			for _, o := range op {
				mais = append(mais, m+o)
			}
		}
		monta = mais
	}
	return append(l, monta...)
}

// ssh conecta com mais uma chance: o SSH da TV às vezes larga a primeira conversa.
func (i *instalacaoLG) ssh(s ssh.Signer) (*ssh.Client, error) {
	c, err := sshLG(i.ctx, i.Onde.SSH, s)
	if err != nil && i.ctx.Err() == nil && !strings.Contains(err.Error(), "unable to authenticate") {
		i.contar("SSH: %v", err)
		i.esperar(folegoLG)
		c, err = sshLG(i.ctx, i.Onde.SSH, s)
	}
	if err != nil {
		return nil, err
	}
	i.contar("SSH: %s", c.ServerVersion())
	return c, nil
}

func sshLG(ctx context.Context, endereco string, s ssh.Signer) (*ssh.Client, error) {
	// As TVs de 2014 a 2019 só conhecem os algoritmos que hoje se evitam. É a rede de casa, com
	// a chave que a própria TV deu.
	hoje, antes := ssh.SupportedAlgorithms(), ssh.InsecureAlgorithms()
	conf := &ssh.ClientConfig{
		User: "prisoner", Auth: []ssh.AuthMethod{ssh.PublicKeys(s)}, Timeout: 12 * time.Second,
		// A chave do SSH da TV muda a cada vez que o modo desenvolvedor é ligado.
		HostKeyCallback:   ssh.InsecureIgnoreHostKey(), //nolint:gosec
		HostKeyAlgorithms: append(hoje.HostKeys, antes.HostKeys...),
	}
	conf.KeyExchanges = append(hoje.KeyExchanges, antes.KeyExchanges...)
	conf.Ciphers = append(hoje.Ciphers, antes.Ciphers...)
	conf.MACs = append(hoje.MACs, antes.MACs...)
	t, err := (&net.Dialer{Timeout: 8 * time.Second}).DialContext(ctx, "tcp", endereco)
	if err != nil {
		return nil, ErrSemModoDev
	}
	_ = t.SetDeadline(time.Now().Add(30 * time.Second))
	c, canais, pedidos, err := ssh.NewClientConn(t, endereco, conf)
	if err != nil {
		t.Close()
		return nil, fmt.Errorf("a TV recusou a chave: %w", err)
	}
	_ = t.SetDeadline(time.Time{})
	return ssh.NewClient(c, canais, pedidos), nil
}

// voltar conecta outra vez, com a mesma chave, depois que a TV derrubou a conversa.
func (i *instalacaoLG) voltar() error {
	s, _, err := abrirChaveLG(i.chave.Chave, i.chave.Frase)
	if err != nil {
		return err
	}
	c, err := i.ssh(s)
	if err != nil {
		return err
	}
	i.contar("a conexão caiu e voltou")
	i.usar(c)
	return nil
}

/* ───────────── Mandar comandos ───────────── */

// sessao abre um canal, religando se a conexão caiu.
func (i *instalacaoLG) sessao() (*ssh.Session, error) {
	s, err := i.c.NewSession()
	if err == nil || i.ctx.Err() != nil {
		return s, err
	}
	if err := i.voltar(); err != nil {
		return nil, err
	}
	return i.c.NewSession()
}

func (i *instalacaoLG) rodar(comando string, entrada []byte, limite time.Duration) (string, error) {
	s, err := i.sessao()
	if err != nil {
		return "", err
	}
	defer s.Close()
	relogio := time.AfterFunc(limite, func() { s.Close() })
	defer relogio.Stop()
	if entrada != nil {
		s.Stdin = bytes.NewReader(entrada)
	} else if _, err := s.StdinPipe(); err != nil { // aberta até o fim: ver pedirInstalacao
		return "", err
	}
	b, err := s.CombinedOutput(comando)
	var semCodigo *ssh.ExitMissingError
	if errors.As(err, &semCodigo) {
		err = nil // as TVs nem sempre dizem com que código o comando terminou
	}
	return strings.TrimSpace(string(b)), err
}

// luna faz um pedido aos serviços da TV e lê a resposta em v. Diz se ela respondeu que sim.
func (i *instalacaoLG) luna(uri, dados string, limite time.Duration, v any) bool {
	s, err := i.rodar(luna+" -n 1 luna://"+uri+" '"+dados+"'", nil, limite)
	if a := strings.IndexByte(s, '{'); a > 0 {
		s = s[a:] // às vezes vem um aviso antes
	}
	var r struct {
		ReturnValue  bool   `json:"returnValue"`
		ErrorText    string `json:"errorText"`
		ErrorMessage string `json:"errorMessage"`
	}
	ler := func(v any) error { return json.NewDecoder(strings.NewReader(s)).Decode(v) } // … ou depois
	if ler(&r) != nil || !r.ReturnValue {
		i.contar("%s: %s", uri, cmp.Or(r.ErrorText, r.ErrorMessage, curto(s), fmt.Sprint(err)))
		return false
	}
	if v != nil {
		_ = ler(v)
	}
	return true
}

func curto(s string) string {
	s = strings.Join(strings.Fields(s), " ")
	if r := []rune(s); len(r) > 240 {
		return string(r[:240]) + "…"
	}
	return s
}

// quem conta o modelo e a versão da TV, para o registro.
func (i *instalacaoLG) quem() {
	var v struct{ ModelName, SdkVersion, FirmwareVersion string }
	if i.luna("com.webos.service.tv.systemproperty/getSystemInfo", `{"keys":["modelName","sdkVersion","firmwareVersion"]}`, 12*time.Second, &v) {
		i.contar("TV %s, webOS %s, firmware %s", v.ModelName, v.SdkVersion, v.FirmwareVersion)
	}
}

/* ───────────── Mandar e instalar ───────────── */

var numeros = regexp.MustCompile(`\d+`)

// mandar grava o app na TV e confere o tamanho do que chegou.
func (i *instalacaoLG) mandar() error {
	var err error
	for n := 0; n < 3 && i.ctx.Err() == nil; n++ {
		if n > 0 {
			i.esperar(folegoLG)
		}
		var s string
		if s, err = i.rodar("/bin/mkdir -p "+pastaLG+" 2>/dev/null; /bin/cat > "+arquivoLG, i.Ipk, 2*time.Minute); err != nil {
			i.contar("não gravei o app: %v %s", err, curto(s))
			if faltaEspaco(s) {
				return fmt.Errorf("%w: %s", ErrSemEspaco, curto(s))
			}
			err = fmt.Errorf("não deu para gravar o app na TV: %w %s", err, curto(s))
			continue
		}
		s, _ = i.rodar("/bin/ls -l "+arquivoLG, nil, 15*time.Second)
		if !strings.Contains(s, "vision-tv.ipk") || strings.Contains(strings.ToLower(s), "no such") {
			i.contar("app enviado; a TV não disse o tamanho")
			return nil
		}
		if slices.Contains(numeros.FindAllString(s, -1), strconv.Itoa(len(i.Ipk))) {
			i.contar("app %s enviado, %d KB", i.Versao, len(i.Ipk)>>10)
			return nil
		}
		i.contar("o app chegou pela metade: %s", curto(s))
		err = errors.New("o app chegou pela metade na TV")
	}
	return cmp.Or(err, i.ctx.Err())
}

func faltaEspaco(s string) bool {
	s = strings.ToLower(s)
	return strings.Contains(s, "no space") || strings.Contains(s, "enospc") || strings.Contains(s, "not enough") || strings.Contains(s, "disk full")
}

// recusaLG é um "não" da TV (diferente de ela ter parado de responder).
type recusaLG struct{ motivo string }

func (r recusaLG) Error() string { return "a TV não instalou o app: " + r.motivo }

// instalar pede a instalação; se não der, vê se o app entrou mesmo assim e tenta do zero.
func (i *instalacaoLG) instalar() error {
	err := i.pedirInstalacao()
	if err == nil || i.ctx.Err() != nil {
		return err
	}
	i.contar("%v", err)
	if faltaEspaco(err.Error()) {
		return fmt.Errorf("%w: %w", ErrSemEspaco, err)
	}
	var nao recusaLG
	recusou := errors.As(err, &nao)
	i.esperar(folegoLG)
	versao, tem := i.naTv()
	if !recusou && tem && (i.Versao == "" || versao == i.Versao) {
		i.contar("a TV parou de contar, mas o app está instalado")
		return nil
	}
	if tem {
		i.contar("tirando o app antigo (%s) para tentar do zero", versao)
		if err := i.acompanhar("remove", `{"id":"`+AppLG+`","subscribe":true}`, tirou, time.Minute); err != nil {
			i.contar("tirar o app: %v", err)
		}
		i.esperar(folegoLG)
	}
	if err := i.mandar(); err != nil {
		return err
	}
	if err = i.pedirInstalacao(); err == nil {
		i.contar("instalou na segunda tentativa")
		return nil
	}
	i.contar("%v", err)
	if faltaEspaco(err.Error()) {
		return fmt.Errorf("%w: %w", ErrSemEspaco, err)
	}
	if i.esperar(folegoLG); !errors.As(err, &nao) {
		if versao, tem := i.naTv(); tem && (i.Versao == "" || versao == i.Versao) {
			return nil
		}
	}
	return err
}

// naTv diz se o app está instalado e em que versão.
func (i *instalacaoLG) naTv() (versao string, tem bool) {
	var v struct {
		Apps []struct{ ID, Version string }
	}
	if !i.luna("com.webos.applicationManager/dev/listApps", `{}`, 20*time.Second, &v) {
		return "", false
	}
	for _, a := range v.Apps {
		if a.ID == AppLG {
			return a.Version, true
		}
	}
	return "", false
}

// O que a TV diz quando acaba (os mesmos sinais que o ares-install da LG procura).
var (
	falhou   = regexp.MustCompile(`(?i)failed`)
	instalou = regexp.MustCompile(`(?i)installed|^success`)
	tirou    = regexp.MustCompile(`(?i)removed|^success`)
)

func (i *instalacaoLG) pedirInstalacao() error {
	return i.acompanhar("install", `{"id":"com.ares.defaultName","ipkUrl":"`+arquivoLG+`","subscribe":true}`, instalou, 4*time.Minute)
}

// acompanhar faz um pedido ao instalador da TV e lê os passos que ele conta até o fim.
//
// O "luna-send -i" termina quando a entrada dele fecha, mesmo no meio da instalação. Sem
// StdinPipe, o pacote ssh fecha a entrada assim que o comando começa, e a TV não chegava a
// instalar: por isso ela fica aberta até o veredito (o ares-install da LG faz igual).
func (i *instalacaoLG) acompanhar(metodo, dados string, certo *regexp.Regexp, limite time.Duration) error {
	s, err := i.sessao()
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
	relogio := time.AfterFunc(limite, func() { demorou.Store(true); s.Close() })
	defer relogio.Stop()
	if err := s.Start(luna + " -i luna://com.webos.appInstallService/dev/" + metodo + " '" + dados + "' 2>&1"); err != nil {
		return err
	}
	l := bufio.NewScanner(saida)
	l.Buffer(nil, 1<<20)
	ultima, resto := "", "" // o que a TV disse antes de parar, para o registro; e a resposta pela metade
	for l.Scan() {
		ultima = cmp.Or(curto(l.Text()), ultima)
		// Uma resposta por linha ou, em algumas TVs, uma resposta em várias linhas.
		if resto += strings.TrimSpace(l.Text()); !strings.HasPrefix(resto, "{") {
			resto = ""
		}
		if !json.Valid([]byte(resto)) {
			continue
		}
		fim, err := vereditoLG(resto, certo)
		if fim {
			return err
		}
		resto = ""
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

func vereditoLG(resposta string, certo *regexp.Regexp) (fim bool, err error) {
	var v struct {
		ReturnValue  *bool  `json:"returnValue"`
		ErrorText    string `json:"errorText"`
		ErrorMessage string `json:"errorMessage"`
		Details      struct{ State, Reason string }
	}
	if json.Unmarshal([]byte(resposta), &v) != nil {
		return false, nil
	}
	estado := v.Details.State
	switch {
	case (v.ReturnValue != nil && !*v.ReturnValue) || falhou.MatchString(estado):
		return true, recusaLG{cmp.Or(v.Details.Reason, v.ErrorText, v.ErrorMessage, estado)}
	case certo.MatchString(estado):
		return true, nil
	}
	return false, nil
}

/* ───────────── Abrir e conferir ───────────── */

var fichaLG = regexp.MustCompile(`^[A-Za-z0-9_.-]{8,256}$`)

// pegarFicha lê o código da sessão de desenvolvedor, que serve para renovar o modo.
func (i *instalacaoLG) pegarFicha() {
	if s, err := i.rodar("cat /var/luna/preferences/devmode_enabled", nil, 15*time.Second); err == nil && fichaLG.MatchString(s) {
		i.ficha = s
	}
}

// abrir abre o app, com a ficha para ele mesmo renovar o modo desenvolvedor, e vê se ficou aberto.
func (i *instalacaoLG) abrir() {
	dados := `{"id":"` + AppLG + `"}`
	if i.ficha != "" {
		dados = `{"id":"` + AppLG + `","params":{"ficha":"` + i.ficha + `"}}`
	}
	for range 2 {
		i.luna("com.webos.applicationManager/launch", dados, 20*time.Second, nil)
		i.esperar(folegoLG)
		var v struct {
			Running []struct{ ID string }
		}
		if !i.luna("com.webos.applicationManager/dev/running", `{}`, 12*time.Second, &v) {
			return // esta TV não conta o que está aberto
		}
		if slices.ContainsFunc(v.Running, func(a struct{ ID string }) bool { return a.ID == AppLG }) {
			i.contar("o app está aberto")
			return
		}
		i.contar("o app não ficou aberto")
	}
}

// conferir pede ao serviço do app que busque o Vision, da TV mesmo.
func (i *instalacaoLG) conferir() string {
	var v struct {
		Ok                   bool
		Causa, Detalhe, Hora string
	}
	if !i.luna(servicoLG+"/conferir", `{}`, 30*time.Second, &v) {
		return ""
	}
	if v.Ok {
		i.contar("a TV chega no Vision")
		return "ok"
	}
	i.contar("a TV não chega no Vision: %s %s (relógio dela: %s)", v.Causa, curto(v.Detalhe), v.Hora)
	return cmp.Or(v.Causa, "fora")
}

// renovarLG faz o mesmo que o botão "Extend" do app da LG: mais 1000 horas de modo desenvolvedor.
func renovarLG(ctx context.Context, ficha string) error {
	if ficha == "" {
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
		return errors.New("a LG não respondeu")
	}
	defer r.Body.Close()
	return nil
}
