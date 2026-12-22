// Package tvfalsa é uma TV Android de mentira para os testes: fala o protocolo do
// ADB como a de verdade (conferida também com o programa adb do Google).
package tvfalsa

import (
	"bytes"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/tls"
	"encoding/binary"
	"io"
	"net"
	"strings"
	"sync"

	"github.com/dhqdev/vision/apps/instalador/adb"
)

// TV de mentira.
type TV struct {
	Codigo string // código de pareamento; vazio: não pareia
	SoTLS  bool   // depuração sem fio: só entra quem pareou
	Aceita func() bool
	// Comando responde a "shell:…".
	Comando func(cmd string) string

	mu         sync.Mutex
	conhecidas []*rsa.PublicKey
	Arquivos   map[string][]byte
	Perguntas  int
	ouvintes   []net.Listener
}

// Ligar abre a porta da depuração (e a do pareamento, se houver código).
func (t *TV) Ligar(porta, portaPar string) (depuracao, pareamento string, err error) {
	t.Arquivos = map[string][]byte{}
	chave, err := adb.NovaChave("tv")
	if err != nil {
		return "", "", err
	}
	cert, err := adb.CertificadoDaTv(chave)
	if err != nil {
		return "", "", err
	}
	conf := &tls.Config{MinVersion: tls.VersionTLS13, Certificates: []tls.Certificate{cert}, ClientAuth: tls.RequireAnyClientCert}
	l, err := net.Listen("tcp", porta)
	if err != nil {
		return "", "", err
	}
	t.ouvintes = append(t.ouvintes, l)
	go t.ouvir(l, func(c net.Conn) { t.depurar(c, conf) })
	if t.Codigo != "" {
		p, err := net.Listen("tcp", portaPar)
		if err != nil {
			return "", "", err
		}
		t.ouvintes = append(t.ouvintes, p)
		go t.ouvir(p, func(c net.Conn) {
			s := tls.Server(c, conf)
			if s.Handshake() != nil {
				return
			}
			if b, err := adb.PareamentoDaTv(s, t.Codigo); err == nil {
				if k, err := adb.LerPublica(b); err == nil {
					t.lembrar(k)
				}
			}
		})
		pareamento = p.Addr().String()
	}
	return l.Addr().String(), pareamento, nil
}

// Desligar fecha as portas.
func (t *TV) Desligar() {
	for _, l := range t.ouvintes {
		l.Close()
	}
}

func (t *TV) ouvir(l net.Listener, f func(net.Conn)) {
	for {
		c, err := l.Accept()
		if err != nil {
			return
		}
		go func() { defer c.Close(); f(c) }()
	}
}

func (t *TV) lembrar(k *rsa.PublicKey) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.conhecidas = append(t.conhecidas, k)
}

func (t *TV) conhece(f func(*rsa.PublicKey) bool) bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	for _, k := range t.conhecidas {
		if f(k) {
			return true
		}
	}
	return false
}

// Guardou diz o que foi gravado num arquivo.
func (t *TV) Guardou(nome string) []byte {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.Arquivos[nome]
}

func mandar(c io.Writer, cmd string, a0, a1 uint32, d []byte) {
	b := []byte(cmd)
	n := binary.LittleEndian.Uint32(b)
	var soma uint32
	for _, x := range d {
		soma += uint32(x)
	}
	for _, v := range []uint32{a0, a1, uint32(len(d)), soma, n ^ 0xffffffff} {
		b = binary.LittleEndian.AppendUint32(b, v)
	}
	_, _ = c.Write(append(b, d...))
}

func ler(c io.Reader) (cmd string, a0, a1 uint32, d []byte, err error) {
	var b [24]byte
	if _, err = io.ReadFull(c, b[:]); err != nil {
		return
	}
	d = make([]byte, binary.LittleEndian.Uint32(b[12:]))
	_, err = io.ReadFull(c, d)
	return string(b[:4]), binary.LittleEndian.Uint32(b[4:]), binary.LittleEndian.Uint32(b[8:]), d, err
}

const apresentacao = "device::ro.product.name=tv;ro.product.model=TV de Teste;ro.product.device=tv;features=cmd,shell_v2"

func (t *TV) depurar(c net.Conn, conf *tls.Config) {
	if cmd, _, _, _, err := ler(c); err != nil || cmd != "CNXN" {
		return
	}
	if t.SoTLS {
		mandar(c, "STLS", 0x01000000, 0, nil)
		if cmd, _, _, _, err := ler(c); err != nil || cmd != "STLS" {
			return
		}
		conf = conf.Clone()
		conf.VerifyConnection = func(s tls.ConnectionState) error {
			k, _ := s.PeerCertificates[0].PublicKey.(*rsa.PublicKey)
			if k == nil || !t.conhece(func(o *rsa.PublicKey) bool { return o.Equal(k) }) {
				return io.ErrUnexpectedEOF
			}
			return nil
		}
		s := tls.Server(c, conf)
		if s.Handshake() != nil {
			return
		}
		c = s
	} else if !t.autorizar(c) {
		return
	}
	mandar(c, "CNXN", 0x01000001, 1024*1024, []byte(apresentacao))
	t.atender(c)
}

func (t *TV) autorizar(c net.Conn) bool {
	desafio := make([]byte, 20)
	_, _ = rand.Read(desafio)
	mandar(c, "AUTH", 1, 0, desafio)
	for {
		cmd, tipo, _, d, err := ler(c)
		if err != nil || cmd != "AUTH" {
			return false
		}
		switch tipo {
		case 2:
			if t.conhece(func(k *rsa.PublicKey) bool { return rsa.VerifyPKCS1v15(k, crypto.SHA1, desafio, d) == nil }) {
				return true
			}
			mandar(c, "AUTH", 1, 0, desafio)
		case 3:
			k, err := adb.LerPublica(d)
			if err != nil {
				return false
			}
			t.mu.Lock()
			t.Perguntas++
			t.mu.Unlock()
			if t.Aceita != nil && !t.Aceita() {
				return false
			}
			t.lembrar(k)
			return true
		}
	}
}

func (t *TV) atender(c net.Conn) {
	type fluxo struct {
		dele uint32
		sync bytes.Buffer
		eh   bool
	}
	fluxos := map[uint32]*fluxo{}
	var n uint32
	for {
		cmd, a0, a1, d, err := ler(c)
		if err != nil {
			return
		}
		switch cmd {
		case "OPEN":
			n++
			destino := strings.TrimRight(string(d), "\x00")
			f := &fluxo{dele: a0, eh: destino == "sync:"}
			fluxos[n] = f
			mandar(c, "OKAY", n, a0, nil)
			if s, ok := strings.CutPrefix(destino, "shell:"); ok {
				if r := t.Comando(s); r != "" {
					mandar(c, "WRTE", n, a0, []byte(r+"\n"))
				}
				mandar(c, "CLSE", n, a0, nil)
			}
		case "WRTE":
			f := fluxos[a1]
			if f == nil || !f.eh {
				continue
			}
			f.sync.Write(d)
			mandar(c, "OKAY", a1, a0, nil)
			if nome, conteudo, fim := arquivo(f.sync.Bytes()); fim {
				f.sync.Reset()
				t.mu.Lock()
				t.Arquivos[nome] = conteudo
				t.mu.Unlock()
				mandar(c, "WRTE", a1, a0, []byte("OKAY\x00\x00\x00\x00"))
			}
		case "CLSE":
			mandar(c, "CLSE", 0, a0, nil)
		}
	}
}

// arquivo lê SEND/DATA…/DONE quando já chegou tudo.
func arquivo(b []byte) (nome string, conteudo []byte, fim bool) {
	// Só olha quando o fim chegou: reler tudo a cada pedaço deixaria um arquivo grande lento.
	if len(b) < 8 || string(b[len(b)-8:len(b)-4]) != "DONE" {
		return "", nil, false
	}
	for len(b) >= 8 {
		n := binary.LittleEndian.Uint32(b[4:])
		id := string(b[:4])
		b = b[8:]
		switch {
		case id == "DONE":
			return nome, conteudo, true
		case id != "SEND" && id != "DATA", len(b) < int(n):
			return "", nil, false
		case id == "SEND":
			nome, _, _ = strings.Cut(string(b[:n]), ",")
		default:
			conteudo = append(conteudo, b[:n]...)
		}
		b = b[n:]
	}
	return "", nil, false
}
