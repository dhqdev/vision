// A demonstração do instalador: uma casa de mentira, com uma TV de cada tipo, para ver as
// telas sem nenhuma TV por perto. A "TV da Sala" recebe o app de verdade (tvfalsa).
//
//	go run ./demo
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/dhqdev/vision/apps/instalador/adb/tvfalsa"
	"github.com/dhqdev/vision/apps/instalador/motor"
	"github.com/dhqdev/vision/apps/instalador/outras"
	"github.com/dhqdev/vision/apps/instalador/pacotes"
	"github.com/dhqdev/vision/apps/instalador/tela"
	"github.com/dhqdev/vision/apps/instalador/tvs"
)

type casa struct {
	mu   sync.Mutex
	l    []tvs.Tv
	desc int
	liga time.Duration
	olha map[string]time.Time
}

func (c *casa) Procurar(ctx context.Context, aoAchar func()) {
	for i := range c.l {
		select {
		case <-time.After(700 * time.Millisecond):
		case <-ctx.Done():
			return
		}
		c.mu.Lock()
		c.desc = max(c.desc, i+1)
		c.mu.Unlock()
		aoAchar()
	}
}

func (c *casa) Lista() []tvs.Tv {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]tvs.Tv(nil), c.l[:c.desc]...)
}

func (c *casa) Uma(ip string) (tvs.Tv, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, t := range c.l {
		if t.IP == ip {
			return t, true
		}
	}
	return tvs.Tv{}, false
}
func (c *casa) NoEndereco(_ context.Context, ip string) (tvs.Tv, bool) { return c.Uma(ip) }

// Vigiar liga a depuração sozinha depois de um tempo, como se a pessoa tivesse seguido os passos.
func (c *casa) Vigiar(_ context.Context, ip string) (tvs.Tv, bool) {
	time.Sleep(300 * time.Millisecond)
	c.mu.Lock()
	if c.olha[ip].IsZero() {
		c.olha[ip] = time.Now()
	}
	for i := range c.l {
		if c.l[i].IP == ip && time.Since(c.olha[ip]) > c.liga {
			c.l[i].Aberta = true
		}
	}
	c.mu.Unlock()
	return c.Uma(ip)
}

func main() {
	liga := flag.Duration("liga", 25*time.Second, "quanto a TV demora para ligar a depuração sozinha")
	aceita := flag.Duration("aceita", 4*time.Second, "quanto a pessoa demora para aceitar na TV")
	porta := flag.Int("porta", 0, "porta da página")
	vazia := flag.Bool("vazia", false, "casa sem nenhuma TV")
	flag.Parse()
	ctx, fim := signal.NotifyContext(context.Background(), os.Interrupt)
	defer fim()

	instalado := ""
	tv := &tvfalsa.TV{Aceita: func() bool { time.Sleep(*aceita); return true }, Comando: func(c string) string {
		time.Sleep(150 * time.Millisecond)
		switch {
		case strings.HasPrefix(c, "getprop"):
			return "31"
		case strings.HasPrefix(c, "pm install"):
			time.Sleep(2 * time.Second)
			instalado = "versionCode=1"
			return "Success"
		case strings.HasPrefix(c, "dumpsys"):
			return instalado
		}
		return ""
	}}
	alvo, _, err := tv.Ligar("127.0.0.1:0", "")
	if err != nil {
		log.Fatal(err)
	}
	c := &casa{liga: *liga, olha: map[string]time.Time{}, l: []tvs.Tv{
		{IP: "192.168.0.21", Tipo: tvs.Android, Nome: "TV da Sala", Marca: "TCL", Modelo: "Smart TV Pro"},
		{IP: "192.168.0.22", Tipo: tvs.Fire, Nome: "Fire TV do quarto", Modelo: "AFTSSS", Aberta: true},
		{IP: "192.168.0.23", Tipo: tvs.LG, Nome: "webOS TV UK6510", Marca: "LG", Modelo: "UK6510PSF", Versao: "4.1.0", Ano: 2018, Antiga: true},
		{IP: "192.168.0.26", Tipo: tvs.LG, Nome: "webOS TV UQ8050", Marca: "LG", Modelo: "UQ8050PSB", Versao: "22.0.0", Ano: 2022},
		{IP: "192.168.0.24", Tipo: tvs.Samsung, Nome: "Samsung 7 Series (50)", Marca: "Samsung", Modelo: "UN50TU7000", Ano: 2020},
		{IP: "192.168.0.27", Tipo: tvs.Samsung, Nome: "Samsung 6 Series", Marca: "Samsung", Modelo: "UN49K6500", Ano: 2016, Antiga: true},
		{IP: "192.168.0.25", Tipo: tvs.Roku, Nome: "TV Roku", Modelo: "43S615"},
		{IP: "192.168.0.28", Tipo: tvs.Cast, Nome: "Chromecast da sala", Modelo: "Chromecast"},
	}}
	if *vazia {
		c.l = nil
	}
	pedir := func(ctx context.Context, f func()) {
		f()
		select {
		case <-time.After(*aceita):
		case <-ctx.Done():
		}
	}
	pasta, _ := os.MkdirTemp("", "vision-demo")
	defer os.RemoveAll(pasta)
	m, err := motor.Novo(ctx, motor.Config{
		Versao: "demo", Site: "https://vision.tekvosoft.com", Pasta: filepath.Join(pasta, "p"), Computador: "Notebook", Busca: c,
		PortaDe: func(tvs.Tv, int) string { return alvo },
		PegarApp: func(context.Context, string) (pacotes.App, error) {
			return pacotes.App{Dados: make([]byte, 40<<20), Codigo: 1, Nome: "1.0"}, nil
		},
		AbrirLG: func(ctx context.Context, _, _, _ string, f func()) (bool, string, error) {
			pedir(ctx, f)
			return false, "k", nil
		},
		AbrirSam: func(ctx context.Context, _, _, _ string, f func()) (string, error) { pedir(ctx, f); return "k", nil },
		// A Passphrase escolhe o final: "A1b2C3" dá certo, "naovai" não instala, e o nome de um
		// motivo ("data", "internet", "certificado", "fora") instala numa TV que não chega no Vision.
		InstalarLG: func(_ context.Context, p outras.PedidoLG) (outras.ResultadoLG, error) {
			time.Sleep(time.Second)
			r := outras.ResultadoLG{Chave: &outras.ChaveLG{}, Site: p.Frase}
			switch p.Frase {
			case "A1b2C3":
				r.Site = "ok"
			case "data", "internet", "certificado", "fora", "naovai":
			default:
				return outras.ResultadoLG{}, outras.ErrFrase
			}
			p.Contar("TV UK6510PSF, webOS 4.1.0, firmware 05.30.25")
			for _, passo := range []string{"enviando", "instalando", "abrindo"} {
				p.Passo(passo)
				time.Sleep(time.Second)
			}
			if p.Frase == "naovai" {
				return outras.ResultadoLG{}, errors.New("a TV não instalou o app: motivo de exemplo")
			}
			return r, nil
		},
		PortasAltas: func(context.Context, string) []int { return nil },
	})
	if err != nil {
		log.Fatal(err)
	}
	s, err := tela.Abrir(ctx, m, *porta, fim)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(s.Endereco)
	m.Procurar()
	<-ctx.Done()
}
