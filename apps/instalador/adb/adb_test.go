package adb_test

import (
	"bytes"
	"context"
	"crypto/rand"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/dhqdev/vision/apps/instalador/adb"
	"github.com/dhqdev/vision/apps/instalador/adb/tvfalsa"
)

func ligar(t *testing.T, tv *tvfalsa.TV) (string, string) {
	t.Helper()
	if tv.Comando == nil {
		tv.Comando = func(c string) string { return "eco " + c }
	}
	d, p, err := tv.Ligar("127.0.0.1:0", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(tv.Desligar)
	return d, p
}

func chave(t *testing.T) *adb.Chave {
	t.Helper()
	c, err := adb.AbrirChave(filepath.Join(t.TempDir(), "x", "chave.pem"), "Vision@teste")
	if err != nil {
		t.Fatal(err)
	}
	return c
}

// Conecta (a TV pergunta só na primeira vez), roda um comando e manda um arquivo.
func TestConectarRodarEMandar(t *testing.T) {
	tv := &tvfalsa.TV{}
	alvo, _ := ligar(t, tv)
	arq := filepath.Join(t.TempDir(), "chave.pem")
	dados := make([]byte, 700_123)
	_, _ = rand.Read(dados)
	for vez := range 2 {
		c, err := adb.AbrirChave(arq, "Vision@teste") // a mesma, lida do disco
		if err != nil {
			t.Fatal(err)
		}
		pediu := 0
		k, err := adb.Conectar(context.Background(), alvo, c, adb.Opcoes{AoPedir: func() { pediu++ }})
		if err != nil {
			t.Fatal(err)
		}
		if pediu != 1-vez || !strings.Contains(k.Info, "TV de Teste") {
			t.Fatalf("vez %d: pediu %d, info %q", vez, pediu, k.Info)
		}
		if r, err := k.Rodar(context.Background(), "getprop x", 5*time.Second); err != nil || r != "eco getprop x" {
			t.Fatalf("%q %v", r, err)
		}
		ultimo := 0
		if err := k.Mandar(context.Background(), dados, "/data/local/tmp/a.apk", func(n int) { ultimo = n }); err != nil {
			t.Fatal(err)
		}
		if ultimo != len(dados) || !bytes.Equal(tv.Guardou("/data/local/tmp/a.apk"), dados) {
			t.Fatal("o arquivo chegou diferente")
		}
		if r, err := k.Rodar(context.Background(), "depois", 5*time.Second); err != nil || r != "eco depois" {
			t.Fatalf("%q %v", r, err)
		}
		k.Fechar()
	}
	if tv.Perguntas != 1 {
		t.Fatalf("a TV perguntou %d vezes", tv.Perguntas)
	}
}

func TestRecusadoEOutraCoisaNaPorta(t *testing.T) {
	alvo, _ := ligar(t, &tvfalsa.TV{Aceita: func() bool { return false }})
	if _, err := adb.Conectar(context.Background(), alvo, chave(t), adb.Opcoes{}); !errors.Is(err, adb.ErrRecusado) {
		t.Fatalf("err = %v", err)
	}
	// Ninguém responde na TV: desiste no prazo; e quem fecha a janela não fica esperando.
	espera := make(chan struct{})
	defer close(espera)
	alvo, _ = ligar(t, &tvfalsa.TV{Aceita: func() bool { <-espera; return false }})
	if _, err := adb.Conectar(context.Background(), alvo, chave(t), adb.Opcoes{EsperaAceite: 300 * time.Millisecond}); !errors.Is(err, adb.ErrRecusado) {
		t.Fatalf("err = %v", err)
	}
	ctx, fim := context.WithCancel(context.Background())
	if _, err := adb.Conectar(ctx, alvo, chave(t), adb.Opcoes{AoPedir: fim}); !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v", err)
	}
}

// Depuração sem fio (Android 11+): sem parear não entra; com o código errado também não.
func TestParear(t *testing.T) {
	tv := &tvfalsa.TV{Codigo: "482913", SoTLS: true}
	alvo, par := ligar(t, tv)
	c := chave(t)
	if _, err := adb.Conectar(context.Background(), alvo, c, adb.Opcoes{}); !errors.Is(err, adb.ErrParear) {
		t.Fatalf("err = %v", err)
	}
	if err := adb.Parear(context.Background(), par, "111111", c); !errors.Is(err, adb.ErrCodigo) {
		t.Fatalf("err = %v", err)
	}
	if err := adb.Parear(context.Background(), par, "482913", c); err != nil {
		t.Fatal(err)
	}
	k, err := adb.Conectar(context.Background(), alvo, c, adb.Opcoes{})
	if err != nil {
		t.Fatal(err)
	}
	defer k.Fechar()
	if r, err := k.Rodar(context.Background(), "oi", 5*time.Second); err != nil || r != "eco oi" {
		t.Fatalf("%q %v", r, err)
	}
}

// O programa adb do Google conversa com a TV de mentira: pareia (o mesmo SPAKE2 que o
// instalador usa, do outro lado), conecta, roda comando e manda arquivo. É o que
// garante que os dois lados daqui seguem o protocolo de verdade.
func TestComOAdbDoGoogle(t *testing.T) {
	prog, err := exec.LookPath("adb")
	if err != nil {
		t.Skip("sem o adb instalado")
	}
	casa := t.TempDir()
	rodar := func(args ...string) string {
		ctx, fim := context.WithTimeout(context.Background(), 20*time.Second)
		defer fim()
		c := exec.CommandContext(ctx, prog, append([]string{"-P", "15837"}, args...)...)
		c.Env = append(os.Environ(), "HOME="+casa, "ANDROID_USER_HOME="+casa, "ADB_MDNS=0")
		b, _ := c.CombinedOutput()
		return string(b)
	}
	defer rodar("kill-server")
	for _, sem := range []bool{false, true} {
		tv := &tvfalsa.TV{Codigo: "482913", SoTLS: sem}
		alvo, par := ligar(t, tv)
		if sem {
			if s := rodar("pair", par, "482913"); !strings.Contains(s, "Successfully paired") {
				t.Fatalf("pair: %s", s)
			}
		}
		// Enquanto a TV pergunta à pessoa, o adb diz "failed to authenticate" e segue tentando.
		s := rodar("connect", alvo)
		for range 20 {
			if strings.Contains(s, "connected to") {
				break
			}
			time.Sleep(150 * time.Millisecond)
			s = rodar("connect", alvo)
		}
		if !strings.Contains(s, "connected to") {
			t.Fatalf("connect: %s", s)
		}
		if s := rodar("-s", alvo, "shell", "-x", "oi"); !strings.Contains(s, "eco oi") {
			t.Fatalf("shell: %s", s)
		}
	}
}
