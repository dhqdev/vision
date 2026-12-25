package motor

import (
	"fmt"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/dhqdev/vision/apps/instalador/tvs"
)

// registro guarda o que aconteceu com a TV escolhida, para o botão "Copiar detalhes": quem
// cuida do Vision entende o problema sem estar na frente da TV. Não leva nada que dê acesso
// à TV ou à conta: nem Passphrase, nem chave, nem código, nem o endereço dela.
type registro struct {
	mu     sync.Mutex
	linhas []string
}

const maiorRegistro = 90

func (r *registro) limpar() {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.linhas = nil
}

func (r *registro) contar(f string, a ...any) {
	s := strings.Join(strings.Fields(fmt.Sprintf(f, a...)), " ")
	if l := []rune(s); len(l) > 400 {
		s = string(l[:400]) + "…"
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.linhas = append(r.linhas, time.Now().Format("15:04:05")+" "+s)
	if n := len(r.linhas) - maiorRegistro; n > 0 {
		r.linhas = append([]string(nil), r.linhas[n:]...)
	}
}

func (r *registro) texto(versao string, tv *tvs.Tv) string {
	r.mu.Lock()
	defer r.mu.Unlock()
	l := []string{"Vision na TV " + versao + " (" + runtime.GOOS + "/" + runtime.GOARCH + ")"}
	if tv != nil {
		l = append(l, "TV: "+descrever(*tv))
	}
	s := strings.Join(append(l, r.linhas...), "\n")
	if tv != nil && tv.IP != "" {
		s = strings.ReplaceAll(s, tv.IP, "(TV)")
	}
	return s
}

func descrever(tv tvs.Tv) string {
	var l []string
	for _, s := range []string{string(tv.Tipo), tv.Marca, tv.Modelo, tv.Nome} {
		if s != "" {
			l = append(l, s)
		}
	}
	if tv.Versao != "" {
		l = append(l, "sistema "+tv.Versao)
	}
	if tv.Ano != 0 {
		l = append(l, fmt.Sprintf("de %d", tv.Ano))
	}
	if tv.Aberta {
		l = append(l, "liberada")
	}
	return strings.Join(l, " · ")
}
