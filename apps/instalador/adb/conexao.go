package adb

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"strings"
	"time"
)

const (
	cCNXN = 0x4e584e43
	cOPEN = 0x4e45504f
	cOKAY = 0x59414b4f
	cCLSE = 0x45534c43
	cWRTE = 0x45545257
	cAUTH = 0x48545541
	cSTLS = 0x534c5453

	versao    = 0x01000001
	maxPedaco = 256 * 1024
)

var (
	// ErrRecusado: a pessoa não aceitou (ou não viu) o pedido na tela da TV.
	ErrRecusado = errors.New("a TV não autorizou este computador")
	// ErrParear: a TV só aceita computadores pareados pelo código (depuração sem fio).
	ErrParear = errors.New("a TV pede o código de pareamento")
	// ErrNaoAdb: há algo nessa porta, mas não é uma TV com a depuração ligada.
	ErrNaoAdb = errors.New("a porta não respondeu como uma TV com a depuração ligada")
)

type mensagem struct {
	cmd, a0, a1 uint32
	dados       []byte
}

// Conexao é a ligação com uma TV. Uma tarefa por vez.
type Conexao struct {
	c       net.Conn
	max     int
	soma    bool // aparelhos antigos conferem a soma dos dados
	proximo uint32
	// Info é o que a TV conta dela ("ro.product.model=…").
	Info string
}

// Opcoes de Conectar.
type Opcoes struct {
	// AoPedir é chamada quando a TV vai mostrar a pergunta "Permitir depuração?".
	AoPedir func()
	// EsperaAceite é quanto esperar a pessoa aceitar na TV (padrão: 90 s).
	EsperaAceite time.Duration
}

// Conectar abre a conexão e passa pela autorização.
func Conectar(ctx context.Context, endereco string, chave *Chave, op Opcoes) (*Conexao, error) {
	if op.EsperaAceite == 0 {
		op.EsperaAceite = 90 * time.Second
	}
	bruto, err := (&net.Dialer{Timeout: 6 * time.Second}).DialContext(ctx, "tcp", endereco)
	if err != nil {
		return nil, err
	}
	k := &Conexao{c: bruto, max: 4096, soma: true}
	// Fechar a janela (ou desistir) derruba a espera.
	parar := context.AfterFunc(ctx, func() { bruto.Close() })
	ok := false
	defer func() {
		parar()
		if !ok {
			k.c.Close()
		}
	}()

	_ = k.c.SetDeadline(time.Now().Add(12 * time.Second))
	if err := k.mandar(mensagem{cCNXN, versao, maxPedaco, []byte("host::features=cmd,shell_v2\x00")}); err != nil {
		return nil, err
	}
	assinou := false
	pediu := false
	for {
		m, err := k.ler()
		if err != nil {
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			if pediu {
				return nil, ErrRecusado
			}
			return nil, fmt.Errorf("%w: %v", ErrNaoAdb, err)
		}
		switch m.cmd {
		case cCNXN:
			k.max = min(int(m.a1), maxPedaco)
			k.soma = m.a0 < versao
			k.Info = strings.TrimRight(string(m.dados), "\x00")
			_ = k.c.SetDeadline(time.Time{})
			ok = true
			return k, nil
		case cSTLS:
			// Depuração sem fio: daqui em diante é TLS, e a TV confere a chave pareada.
			if err := k.mandar(mensagem{cSTLS, 0x01000000, 0, nil}); err != nil {
				return nil, err
			}
			conf, err := chave.tls()
			if err != nil {
				return nil, err
			}
			t := tls.Client(k.c, conf)
			if err := t.HandshakeContext(ctx); err != nil {
				return nil, ErrParear
			}
			k.c = t
			// No TLS 1.3 a recusa da chave só aparece na primeira leitura.
			m, err := k.ler()
			if err != nil || m.cmd != cCNXN {
				return nil, ErrParear
			}
			k.max = min(int(m.a1), maxPedaco)
			k.soma = m.a0 < versao
			k.Info = strings.TrimRight(string(m.dados), "\x00")
			_ = k.c.SetDeadline(time.Time{})
			ok = true
			return k, nil
		case cAUTH:
			if m.a0 != 1 {
				continue
			}
			if !assinou {
				assinou = true
				a, err := chave.assinar(m.dados)
				if err != nil {
					return nil, err
				}
				if err := k.mandar(mensagem{cAUTH, 2, 0, a}); err != nil {
					return nil, err
				}
				continue
			}
			if pediu {
				continue // a TV repete o desafio enquanto ninguém responde
			}
			// A TV ainda não conhece este computador: ela pergunta à pessoa.
			pediu = true
			_ = k.c.SetDeadline(time.Now().Add(op.EsperaAceite))
			if err := k.mandar(mensagem{cAUTH, 3, 0, chave.publica()}); err != nil {
				return nil, err
			}
			if op.AoPedir != nil {
				op.AoPedir()
			}
		}
	}
}

// Fechar desliga da TV.
func (k *Conexao) Fechar() { k.c.Close() }

func (k *Conexao) mandar(m mensagem) error {
	b := make([]byte, 24, 24+len(m.dados))
	binary.LittleEndian.PutUint32(b[0:], m.cmd)
	binary.LittleEndian.PutUint32(b[4:], m.a0)
	binary.LittleEndian.PutUint32(b[8:], m.a1)
	binary.LittleEndian.PutUint32(b[12:], uint32(len(m.dados)))
	if k.soma {
		var s uint32
		for _, x := range m.dados {
			s += uint32(x)
		}
		binary.LittleEndian.PutUint32(b[16:], s)
	}
	binary.LittleEndian.PutUint32(b[20:], m.cmd^0xffffffff)
	_, err := k.c.Write(append(b, m.dados...))
	return err
}

func (k *Conexao) ler() (mensagem, error) {
	var b [24]byte
	if _, err := io.ReadFull(k.c, b[:]); err != nil {
		return mensagem{}, err
	}
	m := mensagem{cmd: binary.LittleEndian.Uint32(b[0:]), a0: binary.LittleEndian.Uint32(b[4:]), a1: binary.LittleEndian.Uint32(b[8:])}
	n := binary.LittleEndian.Uint32(b[12:])
	if binary.LittleEndian.Uint32(b[20:]) != m.cmd^0xffffffff || n > 4<<20 {
		return mensagem{}, errors.New("resposta estranha")
	}
	if n > 0 {
		m.dados = make([]byte, n)
		if _, err := io.ReadFull(k.c, m.dados); err != nil {
			return mensagem{}, err
		}
	}
	return m, nil
}

/* ───────────── Um canal com a TV (um comando, um envio) ───────────── */

type canal struct {
	k           *Conexao
	meu, dele   uint32
	guardado    bytes.Buffer
	livre       bool // a TV confirmou o último pedaço: pode mandar outro
	fechado     bool
	fechadoAqui bool
}

func (k *Conexao) abrir(destino string) (*canal, error) {
	k.proximo++
	s := &canal{k: k, meu: k.proximo}
	if err := k.mandar(mensagem{cOPEN, s.meu, 0, append([]byte(destino), 0)}); err != nil {
		return nil, err
	}
	for !s.livre && !s.fechado {
		if err := s.andar(); err != nil {
			return nil, err
		}
	}
	if s.fechado && s.dele == 0 {
		return nil, fmt.Errorf("a TV não abriu %q", strings.SplitN(destino, ":", 2)[0])
	}
	return s, nil
}

// andar lê uma mensagem da TV e trata a deste canal.
func (s *canal) andar() error {
	m, err := s.k.ler()
	if err != nil {
		return err
	}
	switch {
	case m.a1 != s.meu: // sobra de um canal que já fechou
		if m.cmd == cWRTE {
			return s.k.mandar(mensagem{cCLSE, 0, m.a0, nil})
		}
	case m.cmd == cOKAY:
		s.dele, s.livre = m.a0, true
	case m.cmd == cWRTE:
		s.dele = m.a0
		s.guardado.Write(m.dados)
		return s.k.mandar(mensagem{cOKAY, s.meu, s.dele, nil})
	case m.cmd == cCLSE:
		s.fechado = true
	}
	return nil
}

func (s *canal) Write(b []byte) (int, error) {
	total := 0
	for len(b) > 0 {
		for !s.livre {
			if s.fechado {
				return total, io.ErrClosedPipe
			}
			if err := s.andar(); err != nil {
				return total, err
			}
		}
		n := min(len(b), s.k.max)
		s.livre = false
		if err := s.k.mandar(mensagem{cWRTE, s.meu, s.dele, b[:n]}); err != nil {
			return total, err
		}
		b, total = b[n:], total+n
	}
	return total, nil
}

func (s *canal) Read(b []byte) (int, error) {
	for s.guardado.Len() == 0 {
		if s.fechado {
			return 0, io.EOF
		}
		if err := s.andar(); err != nil {
			return 0, err
		}
	}
	return s.guardado.Read(b)
}

func (s *canal) Close() error {
	if s.fechadoAqui {
		return nil
	}
	s.fechadoAqui = true
	return s.k.mandar(mensagem{cCLSE, s.meu, s.dele, nil})
}

/* ───────────── O que se pede à TV ───────────── */

func (k *Conexao) prazo(ctx context.Context, d time.Duration) func() {
	_ = k.c.SetDeadline(time.Now().Add(d))
	parar := context.AfterFunc(ctx, func() { _ = k.c.SetDeadline(time.Now()) })
	return func() { parar(); _ = k.c.SetDeadline(time.Time{}) }
}

// Rodar executa um comando na TV e devolve o que ele escreveu.
func (k *Conexao) Rodar(ctx context.Context, comando string, limite time.Duration) (string, error) {
	defer k.prazo(ctx, limite)()
	s, err := k.abrir("shell:" + comando)
	if err != nil {
		return "", err
	}
	b, err := io.ReadAll(io.LimitReader(s, 1<<20))
	_ = s.Close()
	return strings.TrimSpace(strings.ReplaceAll(string(b), "\r\n", "\n")), err
}

// Mandar grava um arquivo na TV; aoAndar recebe quantos bytes já foram.
func (k *Conexao) Mandar(ctx context.Context, dados []byte, destino string, aoAndar func(int)) error {
	defer k.prazo(ctx, 5*time.Minute)()
	s, err := k.abrir("sync:")
	if err != nil {
		return err
	}
	pedido := func(id string, n uint32, resto []byte) []byte {
		return append(binary.LittleEndian.AppendUint32([]byte(id), n), resto...)
	}
	alvo := destino + ",33188" // -rw-r--r--
	if _, err := s.Write(pedido("SEND", uint32(len(alvo)), []byte(alvo))); err != nil {
		return err
	}
	for i := 0; i < len(dados); {
		n := min(len(dados)-i, 64*1024)
		if _, err := s.Write(pedido("DATA", uint32(n), dados[i:i+n])); err != nil {
			return err
		}
		i += n
		if aoAndar != nil {
			aoAndar(i)
		}
	}
	if _, err := s.Write(pedido("DONE", uint32(time.Now().Unix()), nil)); err != nil {
		return err
	}
	var r [8]byte
	if _, err := io.ReadFull(s, r[:]); err != nil {
		return err
	}
	if string(r[:4]) != "OKAY" {
		msg := make([]byte, min(binary.LittleEndian.Uint32(r[4:]), 4096))
		_, _ = io.ReadFull(s, msg)
		return fmt.Errorf("a TV não gravou o arquivo: %s", msg)
	}
	_, _ = s.Write(pedido("QUIT", 0, nil))
	return s.Close()
}
