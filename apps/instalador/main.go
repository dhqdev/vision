// O instalador do Vision na TV: acha as TVs da casa e coloca o Vision nelas.
//
// É um programa só, sem instalação: abre uma janela, a pessoa escolhe a TV e segue os
// passos. Funciona no Windows, no Mac e no Linux.
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"strings"

	"github.com/dhqdev/vision/apps/instalador/motor"
	"github.com/dhqdev/vision/apps/instalador/tela"
)

// Trocados na montagem com -ldflags "-X main.site=…".
var (
	site   = "https://vision.tekvosoft.com"
	versao = "dev"
)

func main() {
	endereco := flag.String("site", site, "o endereço do Vision que a TV vai abrir")
	porta := flag.Int("porta", 0, "porta da página local (0: qualquer uma)")
	semJanela := flag.Bool("sem-janela", false, "só mostra o endereço da página, sem abrir a janela")
	verVersao := flag.Bool("versao", false, "mostra a versão")
	flag.Parse()
	if *verVersao {
		fmt.Println(versao)
		return
	}
	if err := rodar(strings.TrimRight(*endereco, "/"), *porta, *semJanela); err != nil {
		log.Fatal(err)
	}
}

func rodar(endereco string, porta int, semJanela bool) error {
	ctx, fim := signal.NotifyContext(context.Background(), os.Interrupt)
	defer fim()
	pasta := pastaDoPrograma()
	m, err := motor.Novo(ctx, motor.Config{Versao: versao, Site: endereco, Pasta: pasta, Computador: nomeDoComputador()})
	if err != nil {
		return err
	}
	s, err := tela.Abrir(ctx, m, porta, fim)
	if err != nil {
		return err
	}
	m.Procurar()
	if semJanela {
		fmt.Println(s.Endereco)
	} else if err := abrirJanela(s.Endereco, pasta); err != nil {
		return err
	}
	<-ctx.Done()
	return nil
}

func pastaDoPrograma() string {
	base, err := os.UserConfigDir()
	if err != nil {
		base = os.TempDir()
	}
	return filepath.Join(base, "Vision na TV")
}

// nomeDoComputador é como a TV chama este computador ao perguntar se permite.
func nomeDoComputador() string {
	n, _ := os.Hostname()
	n, _, _ = strings.Cut(n, ".")
	n = strings.Map(func(r rune) rune {
		if r == '-' || r == '_' || (r >= '0' && r <= '9') || (r >= 'A' && r <= 'Z') || (r >= 'a' && r <= 'z') {
			return r
		}
		return -1
	}, n)
	if n == "" {
		return "computador"
	}
	return n
}
