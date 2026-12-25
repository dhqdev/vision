package outras

import (
	"cmp"
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
	"golang.org/x/crypto/ssh"
)

const site = "https://vision.tekvosoft.com/"

// tvWs é uma TV de mentira que fala por websocket. TLS como nas TVs, com o certificado dela.
func tvWs(t *testing.T, f func(r *http.Request, ler func() map[string]any, mandar func(string))) string {
	t.Helper()
	s := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer c.CloseNow()
		f(r, func() map[string]any {
			_, b, err := c.Read(r.Context())
			if err != nil {
				return nil
			}
			var v map[string]any
			_ = json.Unmarshal(b, &v)
			return v
		}, func(s string) { _ = c.Write(r.Context(), websocket.MessageText, []byte(s)) })
	}))
	t.Cleanup(s.Close)
	return "wss" + strings.TrimPrefix(s.URL, "https")
}

func TestLGAbreNoNavegadorOuNoApp(t *testing.T) {
	for _, temApp := range []bool{false, true} {
		var alvo string
		tv := tvWs(t, func(_ *http.Request, ler func() map[string]any, mandar func(string)) {
			for v := ler(); v != nil; v = ler() {
				id := v["id"].(string)
				p := v["payload"].(map[string]any)
				switch {
				case v["type"] == "register" && p["client-key"] == nil:
					mandar(`{"type":"response","id":"` + id + `","payload":{"pairingType":"PROMPT","returnValue":true}}`)
					mandar(`{"type":"registered","id":"` + id + `","payload":{"client-key":"nova"}}`)
				case v["type"] == "register":
					mandar(`{"type":"registered","id":"` + id + `","payload":{"client-key":"` + p["client-key"].(string) + `"}}`)
				case v["uri"] == "ssap://system.launcher/launch" && !temApp:
					mandar(`{"type":"error","id":"` + id + `","error":"404 no such app","payload":{}}`)
				default:
					if s, ok := p["target"].(string); ok {
						alvo = s
					}
					mandar(`{"type":"response","id":"` + id + `","payload":{"returnValue":true}}`)
				}
			}
		})
		pediu := 0
		// A primeira porta não responde (como nas TVs antigas, sem a 3001).
		noApp, chave, err := abrirLG(context.Background(), []string{"wss://127.0.0.1:1/", tv}, site, "", func() { pediu++ })
		if err != nil || noApp != temApp || chave != "nova" || pediu != 1 {
			t.Fatalf("app %v: %v %q %v, pediu %d", temApp, noApp, chave, err, pediu)
		}
		if !temApp && alvo != "https://vision.tekvosoft.com/?tv=webos" {
			t.Fatal(alvo)
		}
		if _, _, err := abrirLG(context.Background(), []string{tv}, site, chave, func() { pediu++ }); err != nil || pediu != 1 {
			t.Fatalf("com a chave guardada: %v, pediu %d", err, pediu)
		}
	}
}

func TestLGRecusaEDemora(t *testing.T) {
	recusa := tvWs(t, func(_ *http.Request, ler func() map[string]any, mandar func(string)) {
		ler()
		mandar(`{"type":"error","id":"registrar","error":"403 User denied access"}`)
		ler()
	})
	if _, _, err := abrirLG(context.Background(), []string{recusa}, site, "", nil); !errors.Is(err, ErrRecusada) {
		t.Fatal(err)
	}
	if _, _, err := abrirLG(context.Background(), []string{"wss://127.0.0.1:1/"}, site, "", nil); !errors.Is(err, ErrSemResposta) {
		t.Fatal(err)
	}
	antes := EsperaAceite
	EsperaAceite = 200 * time.Millisecond
	defer func() { EsperaAceite = antes }()
	quieta := tvWs(t, func(_ *http.Request, ler func() map[string]any, _ func(string)) { ler(); ler() })
	if _, _, err := abrirLG(context.Background(), []string{quieta}, site, "", nil); !errors.Is(err, ErrRecusada) {
		t.Fatal(err)
	}
}

func TestSamsungAbreNoNavegador(t *testing.T) {
	var pedido, dados map[string]any
	caminho := make(chan string, 4)
	tv := tvWs(t, func(r *http.Request, ler func() map[string]any, mandar func(string)) {
		caminho <- r.URL.String()
		if r.URL.Query().Get("token") == "" {
			time.Sleep(time.Second) // a pessoa lendo o pedido na TV
		}
		mandar(`{"event":"ms.channel.connect","data":{"clients":[],"token":"12345678"}}`)
		pedido = ler()
		mandar(`{"event":"ed.apps.launch","data":200}`)
		ler()
	})
	var pediu atomic.Int32 // o aviso vem de outra goroutine
	chave, err := abrirSamsung(context.Background(), []string{tv}, site, "", func() { pediu.Add(1) })
	if err != nil || chave != "12345678" || pediu.Load() != 1 {
		t.Fatalf("%q %v, pediu %d", chave, err, pediu.Load())
	}
	if c := <-caminho; !strings.Contains(c, "samsung.remote.control?name=VmlzaW9u") {
		t.Fatal(c)
	}
	dados = pedido["params"].(map[string]any)["data"].(map[string]any)
	if dados["appId"] != "org.tizen.browser" || dados["metaTag"] != "https://vision.tekvosoft.com/?tv=tizen" {
		t.Fatal(dados)
	}
	if _, err = abrirSamsung(context.Background(), []string{tv}, site, chave, func() { pediu.Add(1) }); err != nil || pediu.Load() != 1 {
		t.Fatalf("com a chave: %v, pediu %d", err, pediu.Load())
	}
	if c := <-caminho; !strings.Contains(c, "token=12345678") {
		t.Fatal(c)
	}
	nao := tvWs(t, func(_ *http.Request, _ func() map[string]any, mandar func(string)) {
		mandar(`{"event":"ms.channel.unauthorized"}`)
	})
	if _, err = abrirSamsung(context.Background(), []string{nao}, site, "", nil); !errors.Is(err, ErrRecusada) {
		t.Fatal(err)
	}
}

// tvLG é o modo desenvolvedor de uma LG antiga: SSH só com os algoritmos velhos.
type tvLG struct {
	mu        sync.Mutex
	comandos  []string
	recebido  []byte
	instalada string   // a versão do app na TV ("": não tem)
	recusas   []string // o que ela diz a cada pedido de instalação ("": instala)
	morre     string   // o instalador da TV cai no meio, dizendo isto
	derruba   bool     // … e a conexão cai junto
	entra     bool     // … mas o app entra
	metade    int      // quantos envios chegam pela metade
	some      int      // quantas vezes o app abre e fecha sozinho
	site      string   // o que o serviço do app conta do Vision
	calada    bool     // não conta tamanho, apps nem o que está aberto (TV de 2014)
	velha     bool     // só os algoritmos mais antigos de todos
	quebra    bool     // responde em várias linhas, com um aviso antes e outro depois
	diz       string   // como ela conta que instalou ("": "installed")
	aberto    bool
}

const (
	versaoIpk = "1.1.0"
	fichaTv   = "0123456789abcdef0123"
)

func (tv *tvLG) mudar(f func()) {
	tv.mu.Lock()
	defer tv.mu.Unlock()
	f()
}

func (tv *tvLG) ligar(t *testing.T, publica ssh.PublicKey) string {
	t.Helper()
	conf := &ssh.ServerConfig{
		PublicKeyAuthAlgorithms: []string{ssh.KeyAlgoRSA},
		PublicKeyCallback: func(m ssh.ConnMetadata, k ssh.PublicKey) (*ssh.Permissions, error) {
			if m.User() != "prisoner" || string(k.Marshal()) != string(publica.Marshal()) {
				return nil, errors.New("não")
			}
			return nil, nil
		},
	}
	if tv.velha {
		conf.KeyExchanges = []string{ssh.InsecureKeyExchangeDH1SHA1}
		conf.Ciphers = []string{ssh.InsecureCipherTripleDESCBC}
		conf.MACs = []string{ssh.InsecureHMACSHA196}
	} else {
		conf.KeyExchanges = []string{ssh.InsecureKeyExchangeDH14SHA1}
		conf.Ciphers = []string{ssh.CipherAES128CTR}
		conf.MACs = []string{ssh.HMACSHA1}
	}
	k, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	dona, _ := ssh.NewSignerFromKey(k)
	velha, _ := ssh.NewSignerWithAlgorithms(dona.(ssh.AlgorithmSigner), []string{ssh.KeyAlgoRSA})
	conf.AddHostKey(velha)
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { l.Close() })
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			go tv.atender(c, conf)
		}
	}()
	return l.Addr().String()
}

func (tv *tvLG) atender(c net.Conn, conf *ssh.ServerConfig) {
	_, canais, pedidos, err := ssh.NewServerConn(c, conf)
	if err != nil {
		return
	}
	go ssh.DiscardRequests(pedidos)
	for n := range canais {
		ch, reqs, err := n.Accept()
		if err != nil {
			return
		}
		go func() {
			defer ch.Close()
			for r := range reqs {
				if r.Type != "exec" {
					_ = r.Reply(false, nil)
					continue
				}
				_ = r.Reply(true, nil)
				var p struct{ Cmd string }
				_ = ssh.Unmarshal(r.Payload, &p)
				tv.mudar(func() { tv.comandos = append(tv.comandos, p.Cmd) })
				tv.fazer(c, ch, p.Cmd)
				return // sem dizer o código de saída, como algumas TVs
			}
		}()
	}
}

func (tv *tvLG) fazer(c net.Conn, ch ssh.Channel, cmd string) {
	dizer := func(s string) {
		if tv.quebra && strings.HasPrefix(s, "{") {
			s = "aviso: luna-send\n" + strings.NewReplacer("{", "{\n  ", ",", ",\n  ", "}", "\n}").Replace(s) + "\nfim"
		}
		_, _ = ch.Write([]byte(s + "\n"))
	}
	if strings.Contains(cmd, "/bin/cat >") {
		b, _ := io.ReadAll(ch)
		tv.mudar(func() {
			if tv.recebido = b; tv.metade > 0 {
				tv.metade--
				tv.recebido = b[:len(b)/2]
			}
		})
		return
	}
	// Como na TV: o "luna-send" termina assim que a entrada fecha, com o trabalho feito ou não.
	fechou := make(chan struct{})
	go func() { _, _ = io.Copy(io.Discard, ch); close(fechou) }()
	if strings.Contains(cmd, "luna-send") {
		select {
		case <-fechou:
			return
		case <-time.After(30 * time.Millisecond):
		}
	}
	tv.mu.Lock()
	defer tv.mu.Unlock()
	switch {
	case strings.Contains(cmd, "/bin/ls -l"):
		if !tv.calada {
			dizer(fmt.Sprintf("-rw-r--r-- 1 prisoner developer %d Jan  1 2017 %s", len(tv.recebido), arquivoLG))
		}
	case strings.Contains(cmd, "dev/install"):
		dizer(`{"returnValue":true,"subscribed":true}`)
		dizer(`{"details":{"state":"ipk verified"},"id":"com.ares.defaultName","statusValue":14}`)
		if tv.morre != "" {
			if dizer(tv.morre); tv.entra {
				tv.instalada = versaoIpk
			}
			if tv.morre = ""; tv.derruba {
				c.Close()
			}
			return
		}
		nao := ""
		if len(tv.recusas) > 0 {
			nao, tv.recusas = tv.recusas[0], tv.recusas[1:]
		}
		if nao != "" {
			dizer(`{"details":{"state":"install failed","reason":"` + nao + `"}}`)
		} else {
			tv.instalada = versaoIpk
			dizer(`{"details":{"packageId":"` + AppLG + `","state":"` + cmp.Or(tv.diz, "installed") + `"},"id":"com.ares.defaultName","statusValue":30}`)
		}
		tv.mu.Unlock()
		<-fechou
		tv.mu.Lock()
	case strings.Contains(cmd, "dev/remove"):
		dizer(`{"returnValue":true,"subscribed":true}`)
		tv.instalada = ""
		dizer(`{"details":{"packageId":"` + AppLG + `","state":"removed"},"id":"` + AppLG + `","statusValue":31}`)
	case tv.calada && strings.Contains(cmd, "/dev/"):
		dizer(`{"returnValue":false,"errorText":"Unknown method"}`)
	case strings.Contains(cmd, "listApps"):
		s := ""
		if tv.instalada != "" {
			s = `,{"id":"` + AppLG + `","version":"` + tv.instalada + `"}`
		}
		dizer(`{"apps":[{"id":"com.outro.app","version":"9.9.9"}` + s + `],"returnValue":true}`)
	case strings.Contains(cmd, "/launch"):
		if tv.aberto = true; tv.some > 0 {
			tv.some--
			tv.aberto = false
		}
		dizer(`{"returnValue":true}`)
	case strings.Contains(cmd, "dev/running"):
		if tv.aberto {
			dizer(`{"running":[{"id":"` + AppLG + `","processid":""}],"returnValue":true}`)
		} else {
			dizer(`{"running":[],"returnValue":true}`)
		}
	case strings.Contains(cmd, servicoLG+"/conferir"):
		dizer(cmp.Or(tv.site, `{"returnValue":false,"errorText":"Service does not exist"}`))
	case strings.Contains(cmd, "getSystemInfo"):
		dizer(`{"returnValue":true,"modelName":"43UK6510PSF","sdkVersion":"4.1.0","firmwareVersion":"05.30.25"}`)
	case strings.Contains(cmd, "devmode_enabled"):
		dizer(fichaTv)
	}
}

func TestLGInstalaPeloModoDesenvolvedor(t *testing.T) {
	antes, padrao := folegoLG, http.DefaultClient
	folegoLG = 10 * time.Millisecond
	defer func() { folegoLG, http.DefaultClient = antes, padrao }()
	var renovou atomic.Int32
	http.DefaultClient = &http.Client{Transport: rota(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host == "developer.lge.com" && r.URL.Query().Get("sessionToken") == fichaTv {
			renovou.Add(1)
		}
		return &http.Response{StatusCode: http.StatusOK, Body: http.NoBody}, nil
	})}

	k, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	const frase = "0A1B5E"
	//nolint:staticcheck // é assim que a TV tranca a chave
	b, err := x509.EncryptPEMBlock(rand.Reader, "RSA PRIVATE KEY", x509.MarshalPKCS1PrivateKey(k), []byte(frase), x509.PEMCipherAES128)
	if err != nil {
		t.Fatal(err)
	}
	var ligada atomic.Bool
	ligada.Store(true)
	chaves := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if ligada.Load() {
			_ = pem.Encode(w, b)
		} else {
			http.NotFound(w, r)
		}
	}))
	defer chaves.Close()
	pub, _ := ssh.NewPublicKey(&k.PublicKey)
	ipk := []byte("!<arch>\n conteúdo do app")
	guardada := &ChaveLG{Chave: string(pem.EncodeToMemory(b)), Frase: frase}

	// O caminho de cada TV: o que ela faz de estranho, e o que tem de acontecer.
	for _, c := range []struct {
		quem   string
		tv     *tvLG
		p      PedidoLG
		erro   error
		site   string
		tem    []string // no registro
		falta  []string // nem nos comandos, nem no registro
		mandou []string // nos comandos
	}{
		{quem: "tudo certo", tv: &tvLG{site: `{"returnValue":true,"ok":true}`}, p: PedidoLG{Frase: " " + frase + " "}, site: "ok",
			tem:    []string{"TV 43UK6510PSF, webOS 4.1.0", "o app está aberto", "a TV chega no Vision"},
			mandou: []string{`/launch '{"id":"com.tekvosoft.vision","params":{"ficha":"` + fichaTv + `"}}'`, "/bin/rm -f /media/developer/temp/vision-tv.ipk"}, falta: []string{"dev/remove"}},
		{quem: "SSH de 2014, que não conta nada", tv: &tvLG{velha: true, calada: true}, p: PedidoLG{Frase: frase}, tem: []string{"a TV não disse o tamanho"}},
		{quem: "respostas em várias linhas", tv: &tvLG{quebra: true, instalada: "1.0.1", recusas: []string{"conflito"}, site: `{"returnValue":true,"ok":true}`}, p: PedidoLG{Frase: frase}, site: "ok",
			tem: []string{"TV 43UK6510PSF, webOS 4.1.0", "a TV não instalou o app: conflito", "tirando o app antigo (1.0.1)", "o app está aberto"}, falta: []string{"tirar o app:"}},
		{quem: "diz SUCCESS em vez de installed", tv: &tvLG{diz: "SUCCESS"}, p: PedidoLG{Frase: frase}},
		{quem: "Passphrase errada", tv: &tvLG{}, p: PedidoLG{Frase: "FFFFFF"}, erro: ErrFrase},
		{quem: "sem Passphrase", tv: &tvLG{}, erro: ErrFrase},
		{quem: "Passphrase copiada com O, l e S", tv: &tvLG{}, p: PedidoLG{Frase: "oalbSe"}},
		{quem: "Passphrase com espaço no meio", tv: &tvLG{}, p: PedidoLG{Frase: "0A1 B5E"}},
		{quem: "com a chave guardada", tv: &tvLG{}, p: PedidoLG{Guardada: guardada}, tem: []string{"chave guardada"}},
		{quem: "chave guardada de antes, Passphrase igual", tv: &tvLG{}, p: PedidoLG{Guardada: &ChaveLG{Chave: "velha", Frase: frase}}},
		{quem: "o app chegou pela metade", tv: &tvLG{metade: 1}, p: PedidoLG{Frase: frase}, tem: []string{"pela metade", "enviado"}},
		{quem: "recusa por causa do app antigo", tv: &tvLG{instalada: "1.0.1", recusas: []string{"conflito"}}, p: PedidoLG{Frase: frase}, tem: []string{"conflito", "tirando o app antigo (1.0.1)", "segunda tentativa"}, mandou: []string{"dev/remove"}},
		{quem: "recusa sempre", tv: &tvLG{recusas: []string{"pacote ruim", "pacote ruim"}}, p: PedidoLG{Frase: frase}, erro: recusaLG{"pacote ruim"}, falta: []string{"dev/remove", "/launch"}},
		{quem: "sem espaço", tv: &tvLG{recusas: []string{"not enough space"}}, p: PedidoLG{Frase: frase}, erro: ErrSemEspaco},
		{quem: "o instalador da TV cai, mas o app entra", tv: &tvLG{morre: "Segmentation fault", entra: true}, p: PedidoLG{Frase: frase}, tem: []string{"Segmentation fault", "mas o app está instalado"}},
		{quem: "a conexão cai no meio", tv: &tvLG{morre: "x", derruba: true, entra: true}, p: PedidoLG{Frase: frase}, tem: []string{"a conexão caiu e voltou"}},
		{quem: "a conexão cai e o app não entra", tv: &tvLG{morre: "x", derruba: true}, p: PedidoLG{Frase: frase}, tem: []string{"segunda tentativa"}},
		{quem: "o app abre e some", tv: &tvLG{some: 1}, p: PedidoLG{Frase: frase}, tem: []string{"o app não ficou aberto", "o app está aberto"}},
		{quem: "TV com a data errada", tv: &tvLG{site: `{"returnValue":true,"ok":false,"causa":"data","detalhe":"CERT_NOT_YET_VALID","hora":"2017-01-01T00:00:00.000Z"}`}, p: PedidoLG{Frase: frase}, site: "data", tem: []string{"relógio dela: 2017"}},
	} {
		t.Run(c.quem, func(t *testing.T) {
			var passos, contou []string
			c.p.Onde = EnderecosLG{SSH: c.tv.ligar(t, pub), Chave: chaves.URL}
			c.p.Ipk, c.p.Versao = ipk, versaoIpk
			c.p.Passo = func(p string) { passos = append(passos, p) }
			c.p.Contar = func(l string) { contou = append(contou, l) }
			renovou.Store(0)
			r, err := InstalarLG(t.Context(), c.p)
			registro, comandos := strings.Join(contou, "\n"), strings.Join(c.tv.comandos, "\n")
			defer func() {
				if t.Failed() {
					t.Log("registro:\n" + registro + "\ncomandos:\n" + comandos)
				}
			}()
			if c.erro != nil {
				if err == nil || (!errors.Is(err, c.erro) && !strings.Contains(err.Error(), c.erro.Error())) {
					t.Fatalf("erro %v, queria %v", err, c.erro)
				}
			} else if err != nil {
				t.Fatal(err)
			} else {
				if string(c.tv.recebido) != string(ipk) || c.tv.instalada != versaoIpk || strings.Join(passos, " ") != "enviando instalando abrindo" || r.Site != c.site {
					t.Errorf("chegou %q, versão %q, passos %v, site %q", c.tv.recebido, c.tv.instalada, passos, r.Site)
				}
				if r.Chave == nil || r.Chave.Frase != frase || renovou.Load() != 1 {
					t.Errorf("chave %v, renovou %d", r.Chave, renovou.Load())
				}
			}
			for _, x := range c.tem {
				if !strings.Contains(registro, x) {
					t.Errorf("o registro não conta %q", x)
				}
			}
			for _, x := range c.mandou {
				if !strings.Contains(comandos, x) {
					t.Errorf("não mandou %q", x)
				}
			}
			for _, x := range c.falta {
				if strings.Contains(comandos, x) {
					t.Errorf("mandou %q", x)
				}
				if strings.Contains(registro, x) {
					t.Errorf("o registro conta %q", x)
				}
			}
			for _, segredo := range []string{frase, fichaTv, "PRIVATE KEY"} {
				if strings.Contains(registro, segredo) {
					t.Errorf("o registro mostra um segredo: %q", segredo)
				}
			}
		})
	}

	onde := EnderecosLG{SSH: (&tvLG{}).ligar(t, pub), Chave: chaves.URL}
	ligada.Store(false)
	if _, err := InstalarLG(t.Context(), PedidoLG{Onde: onde, Ipk: ipk, Frase: frase}); !errors.Is(err, ErrSemChave) {
		t.Fatal(err)
	}
	onde.SSH = "127.0.0.1:1"
	if _, err := InstalarLG(t.Context(), PedidoLG{Onde: onde, Ipk: ipk, Guardada: guardada}); !errors.Is(err, ErrSemModoDev) {
		t.Fatal(err)
	}
}

type rota func(*http.Request) (*http.Response, error)

func (f rota) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestVersaoDaLG(t *testing.T) {
	tv := tvWs(t, func(_ *http.Request, ler func() map[string]any, mandar func(string)) {
		if v := ler(); v["type"] != "hello" {
			t.Errorf("mandou %v antes de se apresentar", v)
		}
		mandar(`{"type":"hello","id":"ola","payload":{"protocolVersion":1,"deviceType":"tv","deviceOS":"webOS","deviceOSVersion":"4.1.0","deviceOSReleaseVersion":"3.8.0","pairingTypes":["PIN","PROMPT","COMBINED"]}}`)
		ler()
	})
	if v := versaoLG(t.Context(), []string{"wss://127.0.0.1:1/", tv}); v != "3.8.0" {
		t.Fatal(v)
	}
	if v := versaoLG(t.Context(), []string{"wss://127.0.0.1:1/"}); v != "" {
		t.Fatal(v)
	}
}
