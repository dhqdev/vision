// Package tela mostra o instalador: uma página local, que só este computador abre.
package tela

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"regexp"
	"strings"
	"sync/atomic"
	"time"

	"github.com/dhqdev/vision/apps/instalador/motor"
)

//go:embed index.html app.css app.js
var arquivos embed.FS

// Servidor da página.
type Servidor struct {
	Endereco string // com a senha de uso único: é o que se abre no navegador
	motor    *motor.Motor
	senha    string
	host     string
	abertas  atomic.Int32
	viu      atomic.Int64 // última vez com a janela aberta
	sair     context.CancelFunc
}

// Espera sem ninguém na página antes de encerrar o programa.
const (
	esperaSemJanela = 8 * time.Second
	esperaPrimeira  = 3 * time.Minute
)

// Abrir começa a servir. sair é chamada quando a pessoa fecha a janela.
func Abrir(ctx context.Context, m *motor.Motor, porta int, sair context.CancelFunc) (*Servidor, error) {
	l, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", porta))
	if err != nil {
		return nil, err
	}
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return nil, err
	}
	s := &Servidor{motor: m, senha: hex.EncodeToString(b), host: l.Addr().String(), sair: sair}
	s.Endereco = "http://" + s.host + "/?t=" + s.senha
	s.viu.Store(time.Now().Add(esperaPrimeira - esperaSemJanela).UnixNano())
	h := &http.Server{Handler: s, ReadHeaderTimeout: 5 * time.Second}
	go func() { _ = h.Serve(l) }()
	context.AfterFunc(ctx, func() { h.Close() })
	go s.vigiar(ctx)
	return s, nil
}

// vigiar encerra o programa quando a janela fecha.
func (s *Servidor) vigiar(ctx context.Context) {
	for ctx.Err() == nil {
		if s.abertas.Load() == 0 && time.Since(time.Unix(0, s.viu.Load())) > esperaSemJanela {
			s.sair()
			return
		}
		select {
		case <-time.After(time.Second):
		case <-ctx.Done():
		}
	}
}

func (s *Servidor) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// Só esta máquina, pelo endereço certo e com a senha que só a nossa janela conhece:
	// um site aberto no navegador não consegue mandar nada para cá.
	senha := r.Header.Get("X-Vision")
	if r.Method == http.MethodGet {
		senha = r.URL.Query().Get("t")
	}
	h := w.Header()
	h.Set("Cache-Control", "no-store")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
	estatico := r.URL.Path == "/app.css" || r.URL.Path == "/app.js"
	if r.Host != s.host || (!estatico && subtle.ConstantTimeCompare([]byte(senha), []byte(s.senha)) != 1) {
		http.Error(w, "abra pelo instalador do Vision", http.StatusForbidden)
		return
	}
	switch {
	case r.Method == http.MethodGet && r.URL.Path == "/estado":
		s.estado(w, r)
	case r.Method == http.MethodGet:
		nome := strings.TrimPrefix(r.URL.Path, "/")
		if nome == "" {
			nome = "index.html"
		}
		b, err := arquivos.ReadFile(nome)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		h.Set("Content-Type", map[string]string{"index.html": "text/html; charset=utf-8", "app.css": "text/css; charset=utf-8", "app.js": "text/javascript; charset=utf-8"}[nome])
		_, _ = w.Write(b)
	case r.Method == http.MethodPost:
		s.pedido(w, r)
	default:
		http.Error(w, "não", http.StatusMethodNotAllowed)
	}
}

// estado manda o Estado agora e a cada mudança, enquanto a janela estiver aberta.
func (s *Servidor) estado(w http.ResponseWriter, r *http.Request) {
	s.abertas.Add(1)
	defer func() {
		s.viu.Store(time.Now().UnixNano())
		s.abertas.Add(-1)
	}()
	w.Header().Set("Content-Type", "text/event-stream")
	mudou, parar := s.motor.Ouvir()
	defer parar()
	c := http.NewResponseController(w)
	batida := time.NewTicker(15 * time.Second)
	defer batida.Stop()
	for {
		b, err := json.Marshal(s.motor.Estado())
		if err != nil {
			return
		}
		if _, err := fmt.Fprintf(w, "data: %s\n\n", b); err != nil {
			return
		}
		if c.Flush() != nil {
			return
		}
		select {
		case <-mudou:
			time.Sleep(40 * time.Millisecond) // junta as mudanças que vêm coladas
		case <-batida.C:
		case <-r.Context().Done():
			return
		}
	}
}

var seisNumeros = regexp.MustCompile(`^\d{6}$`)

func (s *Servidor) pedido(w http.ResponseWriter, r *http.Request) {
	var p struct {
		IP     string `json:"ip"`
		Codigo string `json:"codigo"`
		Porta  int    `json:"porta"`
		Frase  string `json:"frase"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&p); err != nil {
		http.Error(w, "pedido inválido", http.StatusBadRequest)
		return
	}
	var err error
	switch r.URL.Path {
	case "/procurar":
		s.motor.Procurar()
	case "/escolher":
		err = s.motor.Escolher(p.IP)
	case "/endereco":
		err = s.motor.NoEndereco(strings.TrimSpace(p.IP))
	case "/tentar":
		s.motor.Tentar()
	case "/codigo":
		s.motor.PedirCodigo()
	case "/parear":
		if !seisNumeros.MatchString(p.Codigo) || p.Porta < 0 || p.Porta > 65535 {
			http.Error(w, "o código tem 6 números", http.StatusBadRequest)
			return
		}
		s.motor.Parear(p.Codigo, p.Porta)
	case "/navegador":
		s.motor.AbrirNoNavegador()
	case "/passos-lg":
		s.motor.MostrarPassosLG()
	case "/instalar-lg":
		s.motor.InstalarNaLG(strings.TrimSpace(p.Frase))
	case "/desligar":
		s.motor.DesligarDepuracao()
	case "/sair":
		time.AfterFunc(300*time.Millisecond, s.sair) // dá tempo de responder
	default:
		http.NotFound(w, r)
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
