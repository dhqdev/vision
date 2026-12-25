// Package motor conduz a instalação: acha as TVs, guia a pessoa no que falta ligar na TV,
// percebe sozinho quando ela ligou, manda o app e abre. A tela só mostra o Estado.
package motor

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/dhqdev/vision/apps/instalador/adb"
	"github.com/dhqdev/vision/apps/instalador/outras"
	"github.com/dhqdev/vision/apps/instalador/pacotes"
	"github.com/dhqdev/vision/apps/instalador/tvs"
)

// Fase é a tela que a pessoa vê.
type Fase string

const (
	Lista       Fase = "lista"       // as TVs achadas
	Passos      Fase = "passos"      // o que ligar na TV Android; segue sozinho quando ligar
	Codigo      Fase = "codigo"      // o código de 6 números da depuração sem fio
	Escolha     Fase = "escolha"     // LG e Samsung: abrir no navegador (ou instalar, na LG)
	PassosLG    Fase = "passoslg"    // o modo desenvolvedor da LG
	Trabalhando Fase = "trabalhando" // conectando, enviando, instalando, abrindo
	Aceitar     Fase = "aceitar"     // a TV está perguntando se permite
	Pronto      Fase = "pronto"
	NaoDa       Fase = "naoda" // TV que não aceita apps de fora
	Falhou      Fase = "erro"
)

// Estado é tudo o que a tela precisa saber.
type Estado struct {
	Fase       Fase     `json:"fase"`
	Procurando bool     `json:"procurando"`
	SemRede    bool     `json:"semRede"`
	Tvs        []tvs.Tv `json:"tvs"`
	Tv         *tvs.Tv  `json:"tv,omitempty"`
	Etapa      string   `json:"etapa,omitempty"`
	Progresso  float64  `json:"progresso,omitempty"`
	Erro       string   `json:"erro,omitempty"` // um código que a tela explica (nomes em erros.go)
	Detalhe    string   `json:"detalhe,omitempty"`
	Detalhes   string   `json:"detalhes,omitempty"` // o que aconteceu, para copiar (registro.go)
	Modo       string   `json:"modo,omitempty"`     // pronto: "app" ou "navegador"
	Acesso     string   `json:"acesso,omitempty"`   // pronto, na LG: por que a TV não chega no Vision
	PodeFechar bool     `json:"podeFechar,omitempty"`
	Fechada    bool     `json:"fechada,omitempty"` // a depuração da TV foi desligada
	Site       string   `json:"site"`
	Computador string   `json:"computador"` // como a TV vai chamar este computador
}

// Buscador acha as TVs (tvs.Procurador; nos testes, um de mentira).
type Buscador interface {
	Procurar(ctx context.Context, aoAchar func())
	Vigiar(ctx context.Context, ip string) (tvs.Tv, bool)
	NoEndereco(ctx context.Context, ip string) (tvs.Tv, bool)
	Uma(ip string) (tvs.Tv, bool)
	Lista() []tvs.Tv
}

// Config do Motor.
type Config struct {
	Versao     string // a do instalador, para os detalhes
	Site       string // o Vision que a TV vai abrir
	Pasta      string // onde guardar a chave e as TVs já usadas
	Computador string
	Busca      Buscador
	// Trocados só nos testes e na demonstração.
	PegarApp    func(ctx context.Context, nome string) (pacotes.App, error)
	PortaAdb    int
	PortaDe     func(tv tvs.Tv, porta int) string // endereço de uma porta da TV
	AbrirLG     func(ctx context.Context, ip, site, chave string, aoPedir func()) (bool, string, error)
	AbrirSam    func(ctx context.Context, ip, site, chave string, aoPedir func()) (string, error)
	InstalarLG  func(ctx context.Context, p outras.PedidoLG) (outras.ResultadoLG, error)
	Permitir    func(ip string) bool
	PortasAltas func(ctx context.Context, ip string) []int
}

// guardado é o que fica no computador para as próximas vezes.
type guardado struct {
	Chaves  map[string]string          `json:"chaves"` // LG e Samsung: ip → chave
	ChaveLG map[string]*outras.ChaveLG `json:"chaveLG"`
}

// Motor da instalação.
type Motor struct {
	Config
	raiz   context.Context
	chave  *adb.Chave
	diario registro

	mu       sync.Mutex
	e        Estado
	g        guardado
	parar    context.CancelFunc // para a tarefa de agora
	vez      int                // a tarefa que vale; as antigas não mexem mais na tela
	conexao  *adb.Conexao
	ouvintes map[chan struct{}]bool
}

// Novo Motor. ctx encerra tudo.
func Novo(ctx context.Context, c Config) (*Motor, error) {
	if c.Busca == nil {
		c.Busca = tvs.Novo()
	}
	if c.PegarApp == nil {
		c.PegarApp = func(ctx context.Context, nome string) (pacotes.App, error) { return pacotes.Pegar(ctx, c.Site, nome) }
	}
	if c.PortaAdb == 0 {
		c.PortaAdb = tvs.PortaAdb
	}
	if c.PortaDe == nil {
		c.PortaDe = endereco
	}
	if c.AbrirLG == nil {
		c.AbrirLG = outras.AbrirLG
	}
	if c.AbrirSam == nil {
		c.AbrirSam = outras.AbrirSamsung
	}
	if c.InstalarLG == nil {
		c.InstalarLG = outras.InstalarLG
	}
	if c.Permitir == nil {
		c.Permitir = tvs.Local
	}
	if c.PortasAltas == nil {
		c.PortasAltas = tvs.PortasAltas
	}
	k, err := adb.AbrirChave(filepath.Join(c.Pasta, "chave.pem"), "Vision@"+c.Computador)
	if k == nil {
		return nil, err
	}
	m := &Motor{Config: c, raiz: ctx, chave: k, ouvintes: map[chan struct{}]bool{},
		e: Estado{Fase: Lista, Tvs: []tvs.Tv{}, Site: c.Site, Computador: c.Computador},
		g: guardado{Chaves: map[string]string{}, ChaveLG: map[string]*outras.ChaveLG{}}}
	if b, err := os.ReadFile(m.arquivo()); err == nil {
		_ = json.Unmarshal(b, &m.g)
		if m.g.Chaves == nil {
			m.g.Chaves = map[string]string{}
		}
		if m.g.ChaveLG == nil {
			m.g.ChaveLG = map[string]*outras.ChaveLG{}
		}
	}
	return m, nil
}

func (m *Motor) arquivo() string { return filepath.Join(m.Pasta, "tvs.json") }

func (m *Motor) guardar(f func(*guardado)) {
	m.mu.Lock()
	defer m.mu.Unlock()
	f(&m.g)
	if b, err := json.Marshal(m.g); err == nil {
		_ = os.WriteFile(m.arquivo(), b, 0o600)
	}
}

// Estado de agora.
func (m *Motor) Estado() Estado {
	m.mu.Lock()
	defer m.mu.Unlock()
	e := m.e
	e.Tvs = slices.Clone(e.Tvs)
	if e.Tv != nil {
		e.Tv = ref(*e.Tv)
	}
	return e
}

// Ouvir avisa quando o Estado muda. Chame sair para deixar de ouvir.
func (m *Motor) Ouvir() (mudou <-chan struct{}, sair func()) {
	c := make(chan struct{}, 1)
	m.mu.Lock()
	m.ouvintes[c] = true
	m.mu.Unlock()
	return c, func() {
		m.mu.Lock()
		delete(m.ouvintes, c)
		m.mu.Unlock()
	}
}

func (m *Motor) mudar(f func(*Estado)) {
	m.mu.Lock()
	defer m.mu.Unlock()
	f(&m.e)
	m.avisar()
}

func (m *Motor) avisar() {
	for c := range m.ouvintes {
		select {
		case c <- struct{}{}:
		default:
		}
	}
}

// tarefa é um trabalho em andamento; só a mais nova mexe na tela.
type tarefa struct {
	m   *Motor
	ctx context.Context
	vez int
}

func (t tarefa) mudar(f func(*Estado)) {
	t.m.mu.Lock()
	defer t.m.mu.Unlock()
	if t.vez != t.m.vez {
		return
	}
	f(&t.m.e)
	t.m.avisar()
}

// comecar encerra a tarefa anterior e roda outra, já com a tela dela.
func (m *Motor) comecar(tela func(*Estado), f func(tarefa)) {
	m.mu.Lock()
	if m.parar != nil {
		m.parar()
	}
	ctx, fim := context.WithCancel(m.raiz)
	m.parar = fim
	m.vez++
	t := tarefa{m, ctx, m.vez}
	if m.conexao != nil {
		m.conexao.Fechar()
		m.conexao = nil
	}
	m.e.Etapa, m.e.Progresso, m.e.Erro, m.e.Detalhe, m.e.Detalhes, m.e.Modo, m.e.Acesso, m.e.PodeFechar, m.e.Fechada = "", 0, "", "", "", "", "", false, false
	tela(&m.e)
	m.avisar()
	m.mu.Unlock()
	if f != nil {
		go f(t)
	}
}

/* ───────────── O que a pessoa pede pela tela ───────────── */

// Procurar volta para a lista e procura as TVs, de novo e de novo, enquanto ela estiver na tela.
func (m *Motor) Procurar() {
	m.comecar(func(e *Estado) { e.Fase, e.Tv, e.Procurando = Lista, nil, true }, func(t tarefa) {
		for t.ctx.Err() == nil {
			t.mudar(func(e *Estado) { e.Procurando, e.SemRede = true, len(tvs.MinhasRedes()) == 0 })
			m.Busca.Procurar(t.ctx, func() { t.mudar(func(e *Estado) { e.Tvs = m.Busca.Lista() }) })
			t.mudar(func(e *Estado) { e.Procurando = false })
			dormir(t.ctx, 5*time.Second)
		}
	})
}

// Escolher uma TV da lista.
func (m *Motor) Escolher(ip string) error {
	tv, ok := m.Busca.Uma(ip)
	if !ok || !m.Permitir(ip) {
		return errors.New("tv desconhecida")
	}
	m.seguir(tv)
	return nil
}

// NoEndereco confere um IP digitado e segue com ele.
func (m *Motor) NoEndereco(ip string) error {
	if !m.Permitir(ip) {
		return errors.New("endereço de fora da rede de casa")
	}
	m.comecar(func(e *Estado) { e.Fase, e.Tv, e.Etapa = Trabalhando, nil, "procurando" }, func(t tarefa) {
		tv, ok := m.Busca.NoEndereco(t.ctx, ip)
		if t.ctx.Err() != nil {
			return
		}
		if !ok {
			t.falhar(erroSemTv, nil)
			return
		}
		m.seguir(tv)
	})
	return nil
}

func (m *Motor) seguir(tv tvs.Tv) {
	m.diario.limpar()
	m.diario.contar("escolhida: %s", descrever(tv))
	switch tv.Tipo {
	case tvs.Android, tvs.Fire:
		if tv.Aberta || tv.PortaSemFio != 0 {
			m.instalar(tv)
		} else {
			m.esperar(tv)
		}
	case tvs.LG, tvs.Samsung:
		m.comecar(func(e *Estado) { e.Fase, e.Tv = Escolha, ref(tv) }, nil)
	default:
		m.comecar(func(e *Estado) { e.Fase, e.Tv = NaoDa, ref(tv) }, nil)
	}
}

// esperar mostra o que ligar na TV e segue sozinho assim que a depuração responder.
func (m *Motor) esperar(tv tvs.Tv) {
	m.comecar(func(e *Estado) { e.Fase, e.Tv = Passos, ref(tv) }, func(t tarefa) {
		for t.ctx.Err() == nil {
			nova, ok := m.Busca.Vigiar(t.ctx, tv.IP)
			if t.ctx.Err() != nil {
				return
			}
			if ok {
				nova.Nome = tv.Nome
				t.mudar(func(e *Estado) { e.Tv = &nova })
				if nova.Aberta || nova.PortaSemFio != 0 {
					m.instalar(nova)
					return
				}
			}
			dormir(t.ctx, 700*time.Millisecond)
		}
	})
}

// Tentar de novo com a mesma TV.
func (m *Motor) Tentar() {
	e := m.Estado()
	if e.Tv == nil {
		m.Procurar()
		return
	}
	if tv, ok := m.Busca.Uma(e.Tv.IP); ok {
		m.seguir(tv)
		return
	}
	m.seguir(*e.Tv)
}

// PedirCodigo mostra a tela do código de 6 números (TV só com a depuração sem fio).
func (m *Motor) PedirCodigo() {
	if e := m.Estado(); e.Tv != nil {
		m.codigo(*e.Tv, "")
	}
}

// MostrarPassosLG abre o guia do modo desenvolvedor da LG.
func (m *Motor) MostrarPassosLG() {
	m.comecar(func(e *Estado) { e.Fase = PassosLG }, func(t tarefa) {
		e := m.Estado()
		if e.Tv == nil {
			return
		}
		for t.ctx.Err() == nil { // mostra na tela quando o modo desenvolvedor ligou
			if tv, ok := m.Busca.Vigiar(t.ctx, e.Tv.IP); ok && t.ctx.Err() == nil {
				t.mudar(func(e *Estado) { e.Tv = ref(tv) })
			}
			dormir(t.ctx, 2*time.Second)
		}
	})
}

// Fechar encerra a tarefa em andamento.
func (m *Motor) Fechar() {
	m.comecar(func(e *Estado) { e.Fase = Lista }, nil)
}

// ref: uma cópia para o Estado, que as tarefas não mexem mais.
func ref(tv tvs.Tv) *tvs.Tv { return &tv }

func dormir(ctx context.Context, d time.Duration) {
	select {
	case <-time.After(d):
	case <-ctx.Done():
	}
}
