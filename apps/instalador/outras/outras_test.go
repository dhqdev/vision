package outras

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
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
	mu       sync.Mutex
	comandos []string
	recebido []byte
	falha    bool
	morre    string // o instalador da TV cai no meio, dizendo isto
	abriu    bool
}

func (tv *tvLG) ligar(t *testing.T, publica ssh.PublicKey) string {
	t.Helper()
	k, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	dona, _ := ssh.NewSignerFromKey(k)
	velha, _ := ssh.NewSignerWithAlgorithms(dona.(ssh.AlgorithmSigner), []string{ssh.KeyAlgoRSA})
	conf := &ssh.ServerConfig{
		PublicKeyAuthAlgorithms: []string{ssh.KeyAlgoRSA},
		PublicKeyCallback: func(m ssh.ConnMetadata, k ssh.PublicKey) (*ssh.Permissions, error) {
			if m.User() != "prisoner" || string(k.Marshal()) != string(publica.Marshal()) {
				return nil, errors.New("não")
			}
			return nil, nil
		},
	}
	conf.KeyExchanges = []string{ssh.InsecureKeyExchangeDH14SHA1}
	conf.Ciphers = []string{ssh.CipherAES128CTR}
	conf.MACs = []string{ssh.HMACSHA1}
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
				tv.mu.Lock()
				tv.comandos = append(tv.comandos, p.Cmd)
				tv.mu.Unlock()
				switch {
				case strings.Contains(p.Cmd, "/bin/cat >"):
					b, _ := io.ReadAll(ch)
					tv.mu.Lock()
					tv.recebido = b
					tv.mu.Unlock()
				case strings.Contains(p.Cmd, "dev/install"):
					// Como na TV: o "luna-send -i" termina assim que a entrada fecha, com o app instalado ou não.
					fechou := make(chan struct{})
					go func() { _, _ = io.Copy(io.Discard, ch); close(fechou) }()
					_, _ = ch.Write([]byte("{\"returnValue\":true,\"subscribed\":true}\n{\"details\":{\"state\":\"ipk verified\"}}\n"))
					select {
					case <-fechou:
						return
					case <-time.After(150 * time.Millisecond): // a TV instalando
					}
					switch {
					case tv.morre != "":
						_, _ = ch.Write([]byte(tv.morre + "\n"))
						return
					case tv.falha:
						_, _ = ch.Write([]byte("{\"details\":{\"state\":\"FAILED_IPKG_INSTALL\",\"reason\":\"sem espaço\"}}\n"))
					default:
						_, _ = ch.Write([]byte("{\"details\":{\"state\":\"installed\"}}\n"))
					}
					<-fechou
				case strings.Contains(p.Cmd, "luna-send"):
					fechou := make(chan struct{})
					go func() { _, _ = io.Copy(io.Discard, ch); close(fechou) }()
					select {
					case <-fechou:
						return
					case <-time.After(50 * time.Millisecond):
						tv.mu.Lock()
						tv.abriu = true
						tv.mu.Unlock()
						_, _ = ch.Write([]byte("{\"returnValue\":true}\n"))
					}
				case strings.Contains(p.Cmd, "devmode_enabled"):
					_, _ = ch.Write([]byte("não é um código"))
				}
				return // sem dizer o código de saída, como algumas TVs
			}
		}()
	}
}

func TestLGInstalaPeloModoDesenvolvedor(t *testing.T) {
	k, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	//nolint:staticcheck // é assim que a TV tranca a chave
	b, err := x509.EncryptPEMBlock(rand.Reader, "RSA PRIVATE KEY", x509.MarshalPKCS1PrivateKey(k), []byte("A1b2C3"), x509.PEMCipherAES128)
	if err != nil {
		t.Fatal(err)
	}
	ligada := true
	chaves := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if ligada {
			_ = pem.Encode(w, b)
		} else {
			http.NotFound(w, nil)
		}
	}))
	defer chaves.Close()
	pub, _ := ssh.NewPublicKey(&k.PublicKey)
	tv := &tvLG{}
	onde := EnderecosLG{SSH: tv.ligar(t, pub), Chave: chaves.URL}
	ipk := []byte("!<arch>\n conteúdo do app")
	nada := func(string) {}

	if _, err := InstalarLG(t.Context(), onde, ipk, "errada", nil, nada); !errors.Is(err, ErrFrase) {
		t.Fatal(err)
	}
	var passos []string
	g, err := InstalarLG(t.Context(), onde, ipk, " A1b2C3 ", nil, func(p string) { passos = append(passos, p) })
	if err != nil {
		t.Fatal(err)
	}
	if string(tv.recebido) != string(ipk) || strings.Join(passos, " ") != "enviando instalando abrindo" {
		t.Fatalf("%q %v", tv.recebido, passos)
	}
	if todos := strings.Join(tv.comandos, "\n"); !strings.Contains(todos, `applicationManager/launch '{"id":"com.tekvosoft.vision"}'`) || !strings.Contains(todos, "/bin/rm -f /media/developer/temp/vision-tv.ipk") {
		t.Fatal(todos)
	}
	if !tv.abriu {
		t.Fatal("instalou e não abriu")
	}
	// Da segunda vez não precisa da Passphrase nem do Key Server ligado.
	ligada = false
	if _, err := InstalarLG(t.Context(), onde, ipk, "", g, nada); err != nil {
		t.Fatal(err)
	}
	if _, err := InstalarLG(t.Context(), onde, ipk, "A1b2C3", nil, nada); !errors.Is(err, ErrSemChave) {
		t.Fatal(err)
	}
	tv.falha = true
	if _, err := InstalarLG(t.Context(), onde, ipk, "", g, nada); err == nil || !strings.Contains(err.Error(), "sem espaço") {
		t.Fatal(err)
	}
	tv.falha, tv.morre = false, "Segmentation fault"
	if _, err := InstalarLG(t.Context(), onde, ipk, "", g, nada); err == nil || !strings.Contains(err.Error(), "Segmentation fault") {
		t.Fatal(err)
	}
	onde.SSH = "127.0.0.1:1"
	if _, err := InstalarLG(t.Context(), onde, ipk, "", g, nada); !errors.Is(err, ErrSemModoDev) {
		t.Fatal(err)
	}
}
