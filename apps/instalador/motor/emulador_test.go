package motor

import (
	"context"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"github.com/dhqdev/vision/apps/instalador/pacotes"
	"github.com/dhqdev/vision/apps/instalador/tvs"
)

// Num Android TV de verdade (o emulador da CI, apps/testes/emulador.sh): manda o APK,
// instala e abre; da segunda vez, vê que já está lá e só abre.
//
//	VISION_EMULADOR=127.0.0.1:5555 VISION_APK=/tmp/apk/VisionTV.apk go test -run NoEmulador ./motor
func TestNoEmulador(t *testing.T) {
	alvo, apk := os.Getenv("VISION_EMULADOR"), os.Getenv("VISION_APK")
	if alvo == "" {
		t.Skip("sem emulador")
	}
	dados, err := os.ReadFile(apk)
	if err != nil {
		t.Fatal(err)
	}
	pasta := t.TempDir()
	// O emulador já conhece a chave do adb desta máquina: ninguém precisa aceitar na tela.
	if k, err := os.ReadFile(os.Getenv("HOME") + "/.android/adbkey"); err == nil {
		if err := os.WriteFile(filepath.Join(pasta, "chave.pem"), k, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	c := &casa{tv: tvs.Tv{IP: ip, Tipo: tvs.Android, Aberta: true}}
	for vez := range 2 {
		m, err := Novo(t.Context(), Config{Site: "http://127.0.0.1", Pasta: pasta, Computador: "ci", Busca: c,
			PegarApp: func(context.Context, string) (pacotes.App, error) {
				return pacotes.App{Dados: dados, Codigo: codigoDoApp(t)}, nil
			},
			PortaDe: func(tvs.Tv, int) string { return alvo }})
		if err != nil {
			t.Fatal(err)
		}
		inicio := time.Now()
		_ = m.Escolher(ip)
		var antes Estado
		for fim := time.Now().Add(4 * time.Minute); ; time.Sleep(20 * time.Millisecond) {
			e := m.Estado()
			if e.Fase != antes.Fase || e.Etapa != antes.Etapa {
				t.Logf("%5.1fs %s %s", time.Since(inicio).Seconds(), e.Fase, e.Etapa)
				antes = e
			}
			if vez == 1 && e.Etapa == "instalando" {
				t.Error("reinstalou a mesma versão")
			}
			if e.Fase == Pronto {
				break
			}
			if e.Fase == Falhou || time.Now().After(fim) {
				t.Fatalf("%+v", e)
			}
		}
		m.Fechar()
	}
}

func codigoDoApp(t *testing.T) int {
	b, err := os.ReadFile("../../android/VERSAO")
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for i, c := range b {
		if c < '0' || c > '9' {
			n, _ = strconv.Atoi(string(b[:i]))
			break
		}
	}
	return n
}
