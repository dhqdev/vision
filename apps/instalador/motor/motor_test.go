package motor

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/dhqdev/vision/apps/instalador/adb/tvfalsa"
	"github.com/dhqdev/vision/apps/instalador/outras"
	"github.com/dhqdev/vision/apps/instalador/pacotes"
	"github.com/dhqdev/vision/apps/instalador/tvs"
)

// casa é uma rede de mentira com uma TV.
type casa struct {
	mu sync.Mutex
	tv tvs.Tv
}

func (c *casa) agora() tvs.Tv {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.tv
}

func (c *casa) mudar(f func(*tvs.Tv)) {
	c.mu.Lock()
	defer c.mu.Unlock()
	f(&c.tv)
}
func (c *casa) Procurar(_ context.Context, aoAchar func())             { aoAchar() }
func (c *casa) Vigiar(_ context.Context, _ string) (tvs.Tv, bool)      { return c.agora(), true }
func (c *casa) NoEndereco(_ context.Context, ip string) (tvs.Tv, bool) { return c.Uma(ip) }
func (c *casa) Uma(ip string) (tvs.Tv, bool)                           { t := c.agora(); return t, t.IP == ip }
func (c *casa) Lista() []tvs.Tv                                        { return []tvs.Tv{c.agora()} }

func porta(t *testing.T, s string) int {
	t.Helper()
	_, p, err := net.SplitHostPort(s)
	if err != nil {
		t.Fatal(err)
	}
	n, _ := strconv.Atoi(p)
	return n
}

const ip = "192.168.0.9"

var apk = pacotes.App{Dados: bytes.Repeat([]byte("app"), 100_000), Codigo: 3, Nome: "1.2"}

func ligar(t *testing.T, c *casa, mais func(*Config)) *Motor {
	t.Helper()
	conf := Config{
		Versao: "1.2.3", Site: "https://vision.tekvosoft.com", Pasta: t.TempDir(), Computador: "teste", Busca: c,
		PegarApp: func(context.Context, string) (pacotes.App, error) { return apk, nil },
		PortaDe:  func(_ tvs.Tv, p int) string { return net.JoinHostPort("127.0.0.1", strconv.Itoa(p)) },
	}
	if mais != nil {
		mais(&conf)
	}
	m, err := Novo(t.Context(), conf)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(m.Fechar)
	return m
}

// ate espera uma fase e devolve o estado.
func ate(t *testing.T, m *Motor, f Fase) Estado {
	t.Helper()
	fim := time.Now().Add(15 * time.Second)
	for time.Now().Before(fim) {
		if e := m.Estado(); e.Fase == f {
			return e
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatalf("esperava %q, está em %+v", f, m.Estado())
	return Estado{}
}

// tvAndroid responde aos comandos da instalação.
type tvAndroid struct {
	mu        sync.Mutex
	instalado int  // versionCode na TV
	outra     bool // assinada com outra chave
	resposta  string
	sdk       string
	comandos  []string
}

func (a *tvAndroid) rodar(cmd string) string {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.comandos = append(a.comandos, cmd)
	switch {
	case strings.HasPrefix(cmd, "getprop"):
		return a.sdk
	case strings.HasPrefix(cmd, "dumpsys"):
		if a.instalado > 0 {
			return "    versionCode=" + strconv.Itoa(a.instalado) + " minSdk=21"
		}
		return "Unable to find package"
	case strings.HasPrefix(cmd, "pm uninstall"):
		a.outra, a.instalado = false, 0
		return "Success"
	case strings.HasPrefix(cmd, "pm install"):
		if a.outra {
			return "Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: signatures do not match]"
		}
		if a.resposta != "" {
			return a.resposta
		}
		a.instalado = apk.Codigo
		return "Success"
	case strings.HasPrefix(cmd, "am start"):
		return "Starting: Intent { cmp=com.tekvosoft.vision.tv/.MainActivity }"
	}
	return ""
}

func (a *tvAndroid) todos() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	return strings.Join(a.comandos, "\n")
}

// O caminho todo: a TV está com a depuração desligada, a pessoa liga, a TV pergunta, a
// pessoa aceita, o app vai, instala e abre. Sem a pessoa apertar mais nada no computador.
func TestDoComecoAoFim(t *testing.T) {
	a := &tvAndroid{sdk: "30", instalado: 1, outra: true}
	aceitou := make(chan struct{})
	tv := &tvfalsa.TV{Comando: a.rodar, Aceita: func() bool { <-aceitou; return true }}
	alvo, _, err := tv.Ligar("127.0.0.1:0", "")
	if err != nil {
		t.Fatal(err)
	}
	defer tv.Desligar()
	c := &casa{tv: tvs.Tv{IP: ip, Tipo: tvs.Android, Nome: "Sala"}}
	m := ligar(t, c, func(k *Config) { k.PortaAdb = porta(t, alvo) })

	m.Procurar()
	for len(m.Estado().Tvs) == 0 {
		time.Sleep(time.Millisecond)
	}
	if err := m.Escolher(ip); err != nil {
		t.Fatal(err)
	}
	ate(t, m, Passos)
	c.mudar(func(tv *tvs.Tv) { tv.Aberta = true })
	ate(t, m, Aceitar)
	close(aceitou)
	e := ate(t, m, Pronto)
	if e.Modo != "app" || !e.PodeFechar || a.instalado != 3 || !bytes.Equal(tv.Guardou(apkNaTv), apk.Dados) {
		t.Fatalf("%+v, versão %d", e, a.instalado)
	}
	if s := a.todos(); !strings.Contains(s, "pm uninstall") || !strings.Contains(s, "rm -f "+apkNaTv) || !strings.Contains(s, "am start") {
		t.Fatal(s)
	}
	m.DesligarDepuracao()
	if e := m.Estado(); e.PodeFechar || !e.Fechada || !strings.Contains(a.todos(), "adb_enabled 0") {
		t.Fatalf("%+v", e)
	}

	// Outra vez, com a mesma versão: não pergunta nem reinstala, só abre.
	a.mu.Lock()
	a.comandos = nil
	a.mu.Unlock()
	m.Tentar()
	for m.Estado().Fase != Trabalhando && m.Estado().Fase != Pronto {
		time.Sleep(time.Millisecond)
	}
	ate(t, m, Pronto)
	if s := a.todos(); strings.Contains(s, "pm install") || !strings.Contains(s, "am start") || tv.Perguntas != 1 {
		t.Fatalf("%s, perguntas %d", s, tv.Perguntas)
	}
}

func TestDepuracaoSemFioPedeOCodigo(t *testing.T) {
	a := &tvAndroid{sdk: "34"}
	tv := &tvfalsa.TV{Codigo: "482913", SoTLS: true, Comando: a.rodar}
	alvo, par, err := tv.Ligar("127.0.0.1:0", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer tv.Desligar()
	for _, anuncia := range []bool{true, false} {
		c := &casa{tv: tvs.Tv{IP: ip, Tipo: tvs.Android, Nome: "Sala"}}
		m := ligar(t, c, func(k *Config) {
			k.PortaAdb = 1
			k.PortasAltas = func(context.Context, string) []int { return []int{porta(t, par), porta(t, alvo)} }
		})
		if err := m.Escolher(ip); err != nil {
			t.Fatal(err)
		}
		ate(t, m, Passos)
		if anuncia {
			c.mudar(func(tv *tvs.Tv) { tv.PortaSemFio, tv.PortaParear = porta(t, alvo), porta(t, par) })
		} else {
			m.PedirCodigo()
		}
		ate(t, m, Codigo)
		m.Parear("000000", 0)
		ate(t, m, Trabalhando)
		if e := ate(t, m, Codigo); e.Erro != erroCodigo {
			t.Fatalf("%+v", e)
		}
		m.Parear("482913", 0)
		if e := ate(t, m, Pronto); e.Modo != "app" {
			t.Fatalf("%+v", e)
		}
		m.Fechar()
	}
}

func TestErrosDaTv(t *testing.T) {
	for resposta, quer := range map[string]string{
		"Failure [INSTALL_FAILED_INSUFFICIENT_STORAGE]":                      erroEspaco,
		"Failure [INSTALL_FAILED_USER_RESTRICTED: Install canceled by user]": erroBloqueada,
		"Failure [INSTALL_PARSE_FAILED_NOT_APK]":                             erroInstalar,
		"sdk 19":                                                             erroAntiga,
		"recusa":                                                             erroRecusado,
	} {
		a := &tvAndroid{sdk: "30", resposta: resposta}
		tv := &tvfalsa.TV{Comando: a.rodar}
		switch resposta {
		case "sdk 19":
			a.sdk = "19"
		case "recusa":
			tv.Aceita = func() bool { return false }
		}
		alvo, _, err := tv.Ligar("127.0.0.1:0", "")
		if err != nil {
			t.Fatal(err)
		}
		m := ligar(t, &casa{tv: tvs.Tv{IP: ip, Tipo: tvs.Fire, Aberta: true}}, func(k *Config) { k.PortaAdb = porta(t, alvo) })
		_ = m.Escolher(ip)
		if e := ate(t, m, Falhou); e.Erro != quer {
			t.Errorf("%s: %q, queria %q", resposta, e.Erro, quer)
		}
		tv.Desligar()
	}
	// Algo na porta que não é uma TV: explica, em vez de ficar tentando para sempre.
	l, _ := net.Listen("tcp", "127.0.0.1:0")
	defer l.Close()
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			c.Close()
		}
	}()
	m := ligar(t, &casa{tv: tvs.Tv{IP: ip, Tipo: tvs.Android, Aberta: true}}, func(k *Config) { k.PortaAdb = porta(t, l.Addr().String()) })
	_ = m.Escolher(ip)
	if e := ate(t, m, Falhou); e.Erro != erroLigada {
		t.Fatalf("%+v", e)
	}
}

func TestLGeSamsung(t *testing.T) {
	c := &casa{tv: tvs.Tv{IP: ip, Tipo: tvs.LG, Nome: "LG"}}
	var chaves []string
	var frases []string
	m := ligar(t, c, func(k *Config) {
		k.AbrirLG = func(_ context.Context, _, _, chave string, pedir func()) (bool, string, error) {
			chaves = append(chaves, chave)
			if chave == "" {
				pedir()
				return false, "k1", nil
			}
			return true, chave, nil
		}
		k.InstalarLG = func(_ context.Context, p outras.PedidoLG) (outras.ResultadoLG, error) {
			frases = append(frases, p.Frase)
			p.Passo("enviando")
			p.Contar("falei com a TV em " + ip)
			switch p.Frase {
			case "A1b2C3", "semweb":
				r := outras.ResultadoLG{Chave: &outras.ChaveLG{Chave: "c", Frase: p.Frase}, Site: "ok"}
				if p.Frase == "semweb" {
					r.Site = "data"
				}
				return r, nil
			case "cheia1":
				return outras.ResultadoLG{}, fmt.Errorf("%w: x", outras.ErrSemEspaco)
			}
			return outras.ResultadoLG{}, outras.ErrFrase
		}
		k.AbrirSam = func(context.Context, string, string, string, func()) (string, error) {
			return "", errors.Join(outras.ErrSemResposta)
		}
	})
	_ = m.Escolher(ip)
	ate(t, m, Escolha)
	m.AbrirNoNavegador()
	if e := ate(t, m, Pronto); e.Modo != "navegador" {
		t.Fatalf("%+v", e)
	}
	m.AbrirNoNavegador()
	if e := ate(t, m, Pronto); e.Modo != "app" && len(chaves) != 2 {
		t.Fatalf("%+v %v", e, chaves)
	}
	m.MostrarPassosLG()
	ate(t, m, PassosLG)
	m.InstalarNaLG("errada")
	if e := ate(t, m, Falhou); e.Erro != erroFrase || !strings.Contains(e.Detalhes, "Vision na TV 1.2.3") || !strings.Contains(e.Detalhes, "falei com a TV em (TV)") || strings.Contains(e.Detalhes, "errada") {
		t.Fatalf("%+v", e)
	}
	m.InstalarNaLG("cheia1")
	if e := ate(t, m, Falhou); e.Erro != erroEspaco {
		t.Fatalf("%+v", e)
	}
	m.InstalarNaLG("semweb")
	if e := ate(t, m, Pronto); e.Modo != "app" || e.Acesso != "data" {
		t.Fatalf("%+v", e)
	}
	m.InstalarNaLG("A1b2C3")
	if e := ate(t, m, Pronto); e.Modo != "app" || e.Acesso != "" || strings.Contains(e.Detalhes, "A1b2C3") {
		t.Fatalf("%+v", e)
	}
	// O que aprendeu fica para a próxima vez que o programa abrir.
	outro, err := Novo(t.Context(), m.Config)
	if err != nil || outro.g.Chaves[ip] != "k1" || outro.g.ChaveLG[ip].Frase != "A1b2C3" {
		t.Fatalf("%v %+v", err, outro.g)
	}
	c.mudar(func(tv *tvs.Tv) { tv.Tipo = tvs.Samsung })
	_ = m.Escolher(ip)
	m.AbrirNoNavegador()
	if e := ate(t, m, Falhou); e.Erro != erroLigada {
		t.Fatalf("%+v", e)
	}
	c.mudar(func(tv *tvs.Tv) { tv.Tipo = tvs.Roku })
	_ = m.Escolher(ip)
	ate(t, m, NaoDa)
	if m.Escolher("8.8.8.8") == nil || m.NoEndereco("8.8.8.8") == nil {
		t.Fatal("aceitou endereço de fora de casa")
	}
}
