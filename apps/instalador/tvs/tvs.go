// Package tvs acha as TVs da rede de casa e diz de que tipo cada uma é.
//
// São três buscas ao mesmo tempo, porque nenhuma sozinha acha todas:
//   - SSDP, o "quem está aí?" que os apps de celular usam (LG, Samsung, Roku, Fire TV);
//   - mDNS, onde as TVs Android dizem o nome e as portas da depuração;
//   - bater nas portas conhecidas de cada endereço da rede (acha a TV mesmo quando o
//     roteador não repassa as duas primeiras, ou o firewall do computador as barra).
package tvs

import (
	"cmp"
	"context"
	"net"
	"net/netip"
	"slices"
	"strings"
	"sync"
	"time"
)

// Tipo da TV: decide como o Vision chega nela.
type Tipo string

const (
	Android Tipo = "android" // Android TV, Google TV e TV Box: recebe o APK
	Fire    Tipo = "fire"    // Fire TV: recebe o APK
	LG      Tipo = "lg"      // webOS: abre no navegador, ou o app pelo modo desenvolvedor
	Samsung Tipo = "samsung" // Tizen: abre no navegador
	Roku    Tipo = "roku"    // não aceita apps de fora nem tem navegador
	Cast    Tipo = "cast"    // Chromecast antigo: só recebe transmissão
	Outra   Tipo = "outra"
)

// Tv é uma TV (ou aparelho ligado nela) achada na rede.
type Tv struct {
	IP     string `json:"ip"`
	Tipo   Tipo   `json:"tipo"`
	Nome   string `json:"nome"`
	Marca  string `json:"marca"` // quem fez: "TCL", "Sony"…
	Modelo string `json:"modelo"`
	Versao string `json:"versao,omitempty"` // do sistema, quando a TV conta: "4.1.0" (webOS)
	Ano    int    `json:"ano,omitempty"`    // LG e Samsung: o ano do modelo
	// Antiga: o navegador dela não conhece os certificados de hoje (LG até 2019, Samsung até 2016).
	Antiga bool `json:"antiga,omitempty"`
	// Aberta: a depuração (ou o modo desenvolvedor da LG) já está ligada.
	Aberta bool `json:"aberta"`
	// PortaSemFio e PortaParear: a "Depuração sem fio" do Android 11+, quando a TV anuncia.
	PortaSemFio int `json:"portaSemFio,omitempty"`
	PortaParear int `json:"portaParear,omitempty"`
}

// O que cada endereço da rede contou.
type pista struct {
	servidor  string            // cabeçalho SERVER do SSDP
	tipos     []string          // os serviços do SSDP
	locais    []string          // onde está a descrição UPnP
	mdns      map[string]achado // serviço → o que ele disse
	portas    map[int]bool      // as que responderam
	olhou     bool
	nome      string
	modelo    string
	marca     string
	versao    string // do sistema
	ano       int
	perguntou bool // a versão já foi pedida
	temEureka bool // responde como um aparelho com o Google Cast
}

type achado struct {
	nome  string
	porta int
	txt   map[string]string
}

// As portas que dizem que ali há uma TV.
const (
	PortaAdb    = 5555
	PortaLgSsh  = 9922
	portaCast   = 8008
	portaCastS  = 8443
	portaCtrl   = 6466 // controle remoto do Android TV pelo celular
	portaLg     = 3000
	portaLgS    = 3001
	portaSam    = 8001
	portaSamS   = 8002
	portaRoku   = 8060
	esperaPorta = 700 * time.Millisecond
)

var portasDeTv = []int{PortaAdb, portaCtrl, portaCast, portaLgS, portaLg, portaSam, portaRoku, PortaLgSsh}

// Procurador guarda o que já achou: cada procura completa as anteriores.
type Procurador struct {
	mu     sync.Mutex
	pistas map[string]*pista
}

// Novo Procurador.
func Novo() *Procurador { return &Procurador{pistas: map[string]*pista{}} }

func (p *Procurador) com(ip string, f func(*pista)) {
	p.mu.Lock()
	defer p.mu.Unlock()
	x := p.pistas[ip]
	if x == nil {
		x = &pista{mdns: map[string]achado{}, portas: map[int]bool{}}
		p.pistas[ip] = x
	}
	f(x)
}

// Lista as TVs achadas até agora, as que recebem o app primeiro.
func (p *Procurador) Lista() []Tv {
	p.mu.Lock()
	defer p.mu.Unlock()
	l := []Tv{}
	for ip, x := range p.pistas {
		if tv, ok := x.tv(ip); ok {
			l = append(l, tv)
		}
	}
	ordem := map[Tipo]int{Android: 0, Fire: 0, LG: 1, Samsung: 1, Outra: 2, Cast: 3, Roku: 3}
	slices.SortFunc(l, func(a, b Tv) int {
		return cmp.Or(cmp.Compare(ordem[a.Tipo], ordem[b.Tipo]), strings.Compare(strings.ToLower(a.Nome), strings.ToLower(b.Nome)), strings.Compare(a.IP, b.IP))
	})
	return l
}

// Uma devolve a TV de um endereço, se houver.
func (p *Procurador) Uma(ip string) (Tv, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if x := p.pistas[ip]; x != nil {
		return x.tv(ip)
	}
	return Tv{}, false
}

// Procurar dá uma volta completa na rede (uns 6 segundos), avisando a cada novidade.
func (p *Procurador) Procurar(ctx context.Context, aoAchar func()) {
	redes := MinhasRedes()
	var wg sync.WaitGroup
	faz := func(f func()) {
		wg.Add(1)
		go func() { defer wg.Done(); f() }()
	}
	olhar := func(ip string) {
		if p.olhar(ctx, ip) {
			aoAchar()
		}
		if p.perguntarVersao(ctx, ip) {
			aoAchar()
		}
	}
	faz(func() { p.ssdp(ctx, redes, 4*time.Second, olhar) })
	faz(func() { p.dns(ctx, redes, 4*time.Second, olhar) })
	faz(func() { p.varrer(ctx, redes, olhar) })
	wg.Wait()
	aoAchar()
}

// Vigiar olha só uma TV, rapidinho: serve para perceber que a pessoa ligou a depuração.
func (p *Procurador) Vigiar(ctx context.Context, ip string) (Tv, bool) {
	var wg sync.WaitGroup
	for _, porta := range []int{PortaAdb, PortaLgSsh} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			sim := bater(ctx, ip, porta, 1200*time.Millisecond)
			p.com(ip, func(x *pista) { x.portas[porta] = sim })
		}()
	}
	wg.Add(1)
	go func() {
		defer wg.Done()
		// O que a TV anuncia de depuração vale só enquanto ela anuncia.
		novas := Novo()
		novas.dns(ctx, MinhasRedes(), 1300*time.Millisecond, func(string) {})
		novas.mu.Lock()
		defer novas.mu.Unlock()
		if n := novas.pistas[ip]; n != nil {
			p.com(ip, func(x *pista) {
				for _, s := range []string{sAdbTls, sAdbParear} {
					delete(x.mdns, s)
				}
				for s, a := range n.mdns {
					x.mdns[s] = a
				}
			})
		}
	}()
	wg.Wait()
	return p.Uma(ip)
}

// NoEndereco confere um IP digitado pela pessoa.
func (p *Procurador) NoEndereco(ctx context.Context, ip string) (Tv, bool) {
	var wg sync.WaitGroup
	for _, porta := range portasDeTv {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if bater(ctx, ip, porta, 2*time.Second) {
				p.com(ip, func(x *pista) { x.portas[porta] = true })
			}
		}()
	}
	wg.Wait()
	p.olhar(ctx, ip)
	p.perguntarVersao(ctx, ip)
	return p.Uma(ip)
}

// Local diz se o endereço é de uma rede de casa: o instalador nunca fala com outros.
func Local(ip string) bool {
	a, err := netip.ParseAddr(ip)
	return err == nil && a.Is4() && (a.IsPrivate() || a.IsLinkLocalUnicast())
}

func (x *pista) temTipo(trecho string) bool {
	return slices.ContainsFunc(x.tipos, func(t string) bool { return strings.Contains(strings.ToLower(t), trecho) })
}

func (x *pista) tv(ip string) (Tv, bool) {
	t := Tv{IP: ip, Nome: x.nome, Marca: x.marca, Modelo: x.modelo}
	servidor, marca := strings.ToLower(x.servidor), strings.ToLower(x.marca)
	modelo := strings.ToLower(x.modelo)
	_, remoto := x.mdns[sRemoto]
	_, remotoV1 := x.mdns[sRemotoV1]
	_, amazon := x.mdns[sAmazon]
	_, adbLigado := x.mdns[sAdb]
	semFio := x.mdns[sAdbTls].porta
	cast, temCast := x.mdns[sCast]
	if t.Nome == "" {
		t.Nome = cmp.Or(cast.txt["fn"], x.mdns[sAmazon].txt["n"], x.mdns[sRemoto].nome, x.mdns[sRemotoV1].nome, x.mdns[sAirplay].nome)
	}
	if t.Modelo == "" {
		t.Modelo = cmp.Or(cast.txt["md"], x.mdns[sAirplay].txt["model"])
	}
	t.Marca = cmp.Or(t.Marca, x.mdns[sAirplay].txt["manufacturer"])
	marca = cmp.Or(marca, strings.ToLower(t.Marca))
	modelo = cmp.Or(modelo, strings.ToLower(t.Modelo))

	switch {
	case x.temTipo("roku:ecp") || strings.Contains(servidor, "roku") || marca == "roku" || (x.portas[portaRoku] && !x.portas[portaCtrl] && !x.portas[PortaAdb]):
		t.Tipo = Roku
	case x.temTipo("lge-com") || strings.Contains(servidor, "webos") || strings.HasPrefix(marca, "lg") || x.portas[PortaLgSsh] || (x.portas[portaLg] && x.portas[portaLgS] && !x.portas[portaCtrl]):
		t.Tipo = LG
	case x.temTipo("samsung.com") || strings.Contains(servidor, "samsung") || strings.Contains(servidor, "tizen") || strings.Contains(marca, "samsung") || (x.portas[portaSam] && !x.portas[portaCtrl] && !x.portas[PortaAdb]):
		t.Tipo = Samsung
	case amazon || strings.HasPrefix(marca, "amazon") || strings.HasPrefix(modelo, "aft"):
		t.Tipo = Fire
	case remoto || remotoV1 || x.portas[portaCtrl]:
		t.Tipo = Android
	case x.portas[PortaAdb] || adbLigado || semFio != 0:
		t.Tipo = Android
	case temCast || x.temEureka || x.portas[portaCast]:
		// Caixas de som e telas com o Google Assistente também falam o Cast: não são TV.
		if modelo != "" && !strings.Contains(modelo, "chromecast") && !strings.Contains(modelo, "tv") {
			return t, false
		}
		// TV que só mostra o Cast: com nome de TV, é um Android TV; "Chromecast" é o antigo.
		t.Tipo = Android
		if strings.HasPrefix(modelo, "chromecast") && !strings.Contains(modelo, "google tv") && !strings.Contains(modelo, "hd") {
			t.Tipo = Cast
		}
	case x.temTipo("dial-multiscreen") || x.temTipo("mediarenderer"):
		if marca == "" && x.nome == "" {
			return t, false
		}
		t.Tipo = Outra
	default:
		return t, false
	}
	switch t.Tipo {
	case Android, Fire:
		t.Aberta = x.portas[PortaAdb]
		t.PortaSemFio, t.PortaParear = semFio, x.mdns[sAdbParear].porta
	case LG:
		t.Aberta = x.portas[PortaLgSsh]
		t.Marca = "LG"
		t.Versao, t.Ano = x.versao, anoLG(x.nome+" "+x.modelo)
		if n := maior(x.versao); n > 0 {
			t.Antiga = n <= 4
		} else {
			t.Antiga = t.Ano > 0 && t.Ano <= 2019
		}
	case Samsung:
		t.Marca = "Samsung"
		t.Ano = x.ano
		t.Antiga = t.Ano > 0 && t.Ano <= 2016
	}
	t.Nome = limparNome(t.Nome)
	if t.Nome == "" {
		t.Nome = map[Tipo]string{Android: "TV Android", Fire: "Fire TV", LG: "TV LG", Samsung: "TV Samsung", Roku: "TV Roku", Cast: "Chromecast", Outra: "TV"}[t.Tipo]
	}
	return t, true
}

// limparNome tira o que só confunde: "[LG] webOS TV OLED55C1", "[TV] Samsung 7 Series (50)".
func limparNome(s string) string {
	s = strings.TrimSpace(s)
	for _, p := range []string{"[LG] ", "[TV] ", "[webOS] "} {
		s = strings.TrimPrefix(s, p)
	}
	if strings.HasPrefix(s, "adb-") {
		return ""
	}
	return s
}

func bater(ctx context.Context, ip string, porta int, espera time.Duration) bool {
	c, err := (&net.Dialer{Timeout: espera}).DialContext(ctx, "tcp4", net.JoinHostPort(ip, itoa(porta)))
	if err != nil {
		return false
	}
	c.Close()
	return true
}
