package motor

import (
	"errors"
	"fmt"
	"net"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/dhqdev/vision/apps/instalador/adb"
	"github.com/dhqdev/vision/apps/instalador/outras"
	"github.com/dhqdev/vision/apps/instalador/pacotes"
	"github.com/dhqdev/vision/apps/instalador/tvs"
)

const (
	appAndroid = "com.tekvosoft.vision.tv"
	apkNaTv    = "/data/local/tmp/VisionTV.apk"
	androidMin = 21 // Android 5
)

// Os erros que a tela sabe explicar (tela/app.js, em ERROS).
const (
	erroSemTv      = "sem_tv"       // nada de TV nesse endereço
	erroRecusado   = "recusado"     // a pessoa não aceitou na TV
	erroCaiu       = "caiu"         // a conexão caiu no meio
	erroSemApp     = "sem_app"      // sem internet para baixar o app
	erroEspaco     = "espaco"       // TV sem espaço
	erroAntiga     = "antiga"       // Android 4 ou mais velho
	erroBloqueada  = "bloqueada"    // a TV proíbe instalar por fora
	erroInstalar   = "instalar"     // outro motivo, no Detalhe
	erroSemPorta   = "sem_porta"    // não achou a porta do pareamento
	erroCodigo     = "codigo"       // código errado
	erroSemModoDev = "sem_modo_dev" // LG
	erroSemChaveLG = "sem_chave"
	erroFrase      = "frase"
	erroLigada     = "sem_resposta" // a TV não respondeu
)

func endereco(tv tvs.Tv, porta int) string { return net.JoinHostPort(tv.IP, strconv.Itoa(porta)) }

func (t tarefa) falhar(codigo string, err error) {
	if t.ctx.Err() == nil {
		t.m.diario.contar("não deu (%s): %v", codigo, err)
	}
	t.mudar(func(e *Estado) {
		e.Fase, e.Erro, e.Detalhes = Falhou, codigo, t.m.diario.texto(t.m.Versao, e.Tv)
		if err != nil {
			e.Detalhe = err.Error()
		}
	})
}

func (t tarefa) etapa(nome string) {
	t.m.diario.contar("%s", nome)
	t.mudar(func(e *Estado) { e.Fase, e.Etapa, e.Progresso = Trabalhando, nome, 0 })
}

// pronto é a tela do fim. acesso: por que a TV não chega no Vision ("": chega, ou não contou).
func (t tarefa) pronto(modo, acesso string, podeFechar bool) {
	t.m.diario.contar("pronto: %s %s", modo, acesso)
	t.mudar(func(e *Estado) {
		e.Fase, e.Modo, e.Acesso, e.PodeFechar = Pronto, modo, acesso, podeFechar
		e.Detalhes = t.m.diario.texto(t.m.Versao, e.Tv)
	})
}

// instalar conecta na TV Android, manda o app e abre.
func (m *Motor) instalar(tv tvs.Tv) {
	m.comecar(func(e *Estado) { e.Fase, e.Tv, e.Etapa = Trabalhando, ref(tv), "conectando" }, func(t tarefa) {
		k, err := m.conectar(t, tv)
		if err != nil {
			m.diario.contar("adb: %v", err)
		}
		switch {
		case t.ctx.Err() != nil:
			return
		case errors.Is(err, adb.ErrParear):
			m.codigo(tv, "")
			return
		case errors.Is(err, adb.ErrRecusado):
			t.falhar(erroRecusado, nil)
			return
		case errors.Is(err, adb.ErrNaoAdb) || (err != nil && tv.PortaSemFio != 0):
			t.falhar(erroLigada, err)
			return
		case err != nil:
			// A depuração foi desligada nesse meio tempo: volta ao guia, que segue sozinho.
			tv.Aberta, tv.PortaSemFio = false, 0
			m.esperar(tv)
			return
		}
		m.mandar(t, k)
	})
}

func (m *Motor) conectar(t tarefa, tv tvs.Tv) (*adb.Conexao, error) {
	op := adb.Opcoes{AoPedir: func() { t.mudar(func(e *Estado) { e.Fase = Aceitar }) }}
	var err error
	if tv.Aberta || tv.PortaSemFio == 0 {
		var k *adb.Conexao
		if k, err = adb.Conectar(t.ctx, m.PortaDe(tv, m.PortaAdb), m.chave, op); err == nil || errors.Is(err, adb.ErrRecusado) {
			return k, err
		}
	}
	if tv.PortaSemFio != 0 {
		return adb.Conectar(t.ctx, m.PortaDe(tv, tv.PortaSemFio), m.chave, op)
	}
	return nil, err
}

var codigoDaVersao = regexp.MustCompile(`versionCode=(\d+)`)

func (m *Motor) mandar(t tarefa, k *adb.Conexao) {
	pronto := false
	defer func() {
		if !pronto {
			k.Fechar()
		}
	}()
	t.etapa("enviando")
	app, err := m.PegarApp(t.ctx, pacotes.NomeAPK)
	if err != nil {
		t.falhar(erroSemApp, err)
		return
	}
	sdk, err := k.Rodar(t.ctx, "getprop ro.build.version.sdk", 15*time.Second)
	if err != nil {
		t.falhar(erroCaiu, err)
		return
	}
	m.diario.contar("Android API %s, app %s (%d)", strings.TrimSpace(sdk), app.Nome, app.Codigo)
	if n, err := strconv.Atoi(strings.TrimSpace(sdk)); err == nil && n < androidMin {
		t.falhar(erroAntiga, nil)
		return
	}
	// A mesma versão já está lá: só abre (reinstalar com outra chave apagaria o login).
	la, _ := k.Rodar(t.ctx, "dumpsys package "+appAndroid, 20*time.Second)
	if v := codigoDaVersao.FindStringSubmatch(la); v == nil || v[1] != strconv.Itoa(app.Codigo) {
		if codigo, err := m.por(t, k, app); err != nil {
			t.falhar(codigo, err)
			return
		}
	}
	t.etapa("abrindo")
	if s, err := k.Rodar(t.ctx, "am start -n "+appAndroid+"/.MainActivity", 20*time.Second); err != nil {
		t.falhar(erroCaiu, err)
		return
	} else if strings.Contains(s, "Error") {
		t.falhar(erroInstalar, errors.New(s))
		return
	}
	pronto = true
	t.pronto("app", "", true)
	m.mu.Lock()
	defer m.mu.Unlock()
	if t.vez != m.vez {
		k.Fechar()
		return
	}
	m.conexao = k
}

// por manda o arquivo e instala. Devolve o código do erro para a tela.
func (m *Motor) por(t tarefa, k *adb.Conexao, app pacotes.App) (string, error) {
	total := float64(len(app.Dados))
	if err := k.Mandar(t.ctx, app.Dados, apkNaTv, func(n int) { t.mudar(func(e *Estado) { e.Progresso = float64(n) / total }) }); err != nil {
		if strings.Contains(err.Error(), "No space") {
			return erroEspaco, err
		}
		return erroCaiu, err
	}
	t.etapa("instalando")
	instala := func() (string, error) { return k.Rodar(t.ctx, "pm install -r "+apkNaTv, 4*time.Minute) }
	s, err := instala()
	m.diario.contar("pm install: %s %v", s, err)
	if err == nil && (strings.Contains(s, "INSTALL_FAILED_UPDATE_INCOMPATIBLE") || strings.Contains(s, "INSTALL_FAILED_VERSION_DOWNGRADE")) {
		// Uma versão com outra assinatura: tira a antiga e põe a nova.
		if _, err = k.Rodar(t.ctx, "pm uninstall "+appAndroid, time.Minute); err == nil {
			s, err = instala()
		}
	}
	_, _ = k.Rodar(t.ctx, "rm -f "+apkNaTv, 15*time.Second)
	switch {
	case err != nil:
		return erroCaiu, err
	case strings.Contains(s, "Success"):
		return "", nil
	case strings.Contains(s, "INSUFFICIENT_STORAGE"):
		return erroEspaco, errors.New(s)
	case strings.Contains(s, "OLDER_SDK"):
		return erroAntiga, errors.New(s)
	case strings.Contains(s, "USER_RESTRICTED"), strings.Contains(s, "VERIFICATION_FAILURE"), strings.Contains(s, "ABORTED"):
		return erroBloqueada, errors.New(s)
	}
	return erroInstalar, fmt.Errorf("%.300s", s)
}

// DesligarDepuracao fecha a porta que foi aberta para instalar. O app continua na TV.
func (m *Motor) DesligarDepuracao() {
	m.mu.Lock()
	k := m.conexao
	m.conexao = nil
	m.mu.Unlock()
	if k == nil {
		return
	}
	// A TV corta a conexão ao obedecer: um erro aqui é o esperado.
	_, _ = k.Rodar(m.raiz, "settings put global adb_wifi_enabled 0; settings put global adb_enabled 0", 6*time.Second)
	k.Fechar()
	m.mudar(func(e *Estado) { e.PodeFechar, e.Fechada = false, true })
}

/* ───────────── Depuração sem fio (Android 11+): o código de 6 números ───────────── */

// codigo mostra a tela do código e vigia: se a TV já aceitar este computador, segue.
func (m *Motor) codigo(tv tvs.Tv, erro string) {
	m.comecar(func(e *Estado) { e.Fase, e.Tv, e.Erro = Codigo, ref(tv), erro }, func(t tarefa) {
		for t.ctx.Err() == nil {
			nova, ok := m.Busca.Vigiar(t.ctx, tv.IP)
			if t.ctx.Err() != nil {
				return
			}
			if ok {
				nova.Nome = tv.Nome
				t.mudar(func(e *Estado) { e.Tv = &nova })
				if nova.Aberta { // ligou a "Depuração USB", que não pede código
					m.instalar(nova)
					return
				}
			}
			dormir(t.ctx, 700*time.Millisecond)
		}
	})
}

// Parear usa o código que está na tela da TV. porta: só quando a TV não a anuncia (0: descobrir).
func (m *Motor) Parear(codigo string, porta int) {
	e := m.Estado()
	if e.Tv == nil {
		return
	}
	tv := *e.Tv
	m.comecar(func(e *Estado) { e.Fase, e.Tv, e.Etapa = Trabalhando, ref(tv), "pareando" }, func(t tarefa) {
		if nova, ok := m.Busca.Uma(tv.IP); ok && nova.PortaParear != 0 {
			nova.Nome = tv.Nome
			tv = nova
		}
		portas := []int{porta}
		var altas []int
		if porta == 0 {
			if portas[0] = tv.PortaParear; portas[0] == 0 {
				altas = m.PortasAltas(t.ctx, tv.IP)
				portas = altas
			}
		}
		err := errors.New("nenhuma porta")
		usada := 0
		for _, p := range portas {
			if err = adb.Parear(t.ctx, m.PortaDe(tv, p), codigo, m.chave); err == nil || errors.Is(err, adb.ErrCodigo) {
				usada = p
				break
			}
		}
		if t.ctx.Err() != nil {
			return
		}
		if errors.Is(err, adb.ErrCodigo) {
			m.codigo(tv, erroCodigo)
			return
		}
		if err != nil {
			m.codigo(tv, erroSemPorta)
			return
		}
		t.etapa("conectando")
		// A porta da conexão é outra: a que a TV anuncia, ou a que sobrou da busca.
		if tv.PortaSemFio == 0 {
			if altas == nil {
				altas = m.PortasAltas(t.ctx, tv.IP)
			}
			for _, p := range altas {
				if p != usada {
					tv.PortaSemFio = p
				}
			}
		}
		k, err := m.conectar(t, tv)
		if t.ctx.Err() != nil {
			return
		}
		if err != nil {
			t.falhar(erroCaiu, err)
			return
		}
		m.mandar(t, k)
	})
}

/* ───────────── LG e Samsung ───────────── */

// AbrirNoNavegador abre o Vision no navegador da TV LG ou Samsung (ou no app da LG, se já instalado).
func (m *Motor) AbrirNoNavegador() {
	e := m.Estado()
	if e.Tv == nil {
		return
	}
	tv := *e.Tv
	m.comecar(func(e *Estado) { e.Fase, e.Etapa = Trabalhando, "abrindo" }, func(t tarefa) {
		m.diario.contar("abrir na TV")
		pedir := func() {
			m.diario.contar("a TV está perguntando se permite")
			t.mudar(func(e *Estado) { e.Fase = Aceitar })
		}
		m.mu.Lock()
		chave := m.g.Chaves[tv.IP]
		m.mu.Unlock()
		modo := "navegador"
		var nova string
		var err error
		if tv.Tipo == tvs.LG {
			var noApp bool
			if noApp, nova, err = m.AbrirLG(t.ctx, tv.IP, m.Site, chave, pedir); noApp {
				modo = "app"
			}
		} else {
			nova, err = m.AbrirSam(t.ctx, tv.IP, m.Site, chave, pedir)
		}
		if t.ctx.Err() != nil {
			return
		}
		if nova != "" && nova != "-" && nova != chave {
			m.guardar(func(g *guardado) { g.Chaves[tv.IP] = nova })
		}
		switch {
		case errors.Is(err, outras.ErrRecusada):
			t.falhar(erroRecusado, nil)
		case err != nil:
			t.falhar(erroLigada, err)
		default:
			t.pronto(modo, "", false)
		}
	})
}

// InstalarNaLG instala o app pelo modo desenvolvedor, com a Passphrase da tela da TV.
func (m *Motor) InstalarNaLG(frase string) {
	e := m.Estado()
	if e.Tv == nil || e.Tv.Tipo != tvs.LG {
		return
	}
	tv := *e.Tv
	m.comecar(func(e *Estado) { e.Fase, e.Etapa = Trabalhando, "conectando" }, func(t tarefa) {
		t.m.diario.contar("instalar o app na LG")
		app, err := m.PegarApp(t.ctx, pacotes.NomeIPK)
		if err != nil {
			t.falhar(erroSemApp, err)
			return
		}
		m.mu.Lock()
		antiga := m.g.ChaveLG[tv.IP]
		m.mu.Unlock()
		r, err := m.InstalarLG(t.ctx, outras.PedidoLG{
			Onde: outras.PadraoLG(tv.IP), Ipk: app.Dados, Versao: app.Nome, Frase: frase, Guardada: antiga,
			Passo: t.etapa, Contar: func(s string) { m.diario.contar("%s", s) },
		})
		if t.ctx.Err() != nil {
			return
		}
		if r.Chave != nil {
			m.guardar(func(g *guardado) { g.ChaveLG[tv.IP] = r.Chave })
		}
		switch {
		case errors.Is(err, outras.ErrFrase):
			t.falhar(erroFrase, nil)
		case errors.Is(err, outras.ErrSemChave):
			t.falhar(erroSemChaveLG, nil)
		case errors.Is(err, outras.ErrSemModoDev):
			t.falhar(erroSemModoDev, nil)
		case errors.Is(err, outras.ErrSemEspaco):
			t.falhar(erroEspaco, err)
		case err != nil:
			t.falhar(erroInstalar, err)
		case r.Site == "ok":
			t.pronto("app", "", false)
		default:
			t.pronto("app", r.Site, false)
		}
	})
}
