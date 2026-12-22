package tvs

import (
	"context"
	"net"
	"slices"
	"strings"
	"sync"
	"time"

	"golang.org/x/net/dns/dnsmessage"
)

/* ───────────── SSDP ───────────── */

var buscasSsdp = []string{
	"urn:lge-com:service:webos-second-screen:1",
	"urn:samsung.com:device:RemoteControlReceiver:1",
	"urn:dial-multiscreen-org:service:dial:1",
	"roku:ecp",
	"ssdp:all",
}

func (p *Procurador) ssdp(ctx context.Context, redes []Rede, espera time.Duration, olhar func(string)) {
	grupo := &net.UDPAddr{IP: net.IPv4(239, 255, 255, 250), Port: 1900}
	var msgs [][]byte
	for _, st := range buscasSsdp {
		msgs = append(msgs, []byte("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: "+st+"\r\n\r\n"))
	}
	avisar, esperar := umaVezPorIP(olhar)
	perguntar(ctx, redes, grupo, msgs, espera, false, func(ip string, b []byte) {
		if p.anotarSsdp(ip, string(b)) {
			avisar(ip)
		}
	})
	esperar()
}

func (p *Procurador) anotarSsdp(ip, texto string) bool {
	linhas := strings.Split(strings.ReplaceAll(texto, "\r\n", "\n"), "\n")
	primeira := strings.ToUpper(linhas[0])
	if !strings.HasPrefix(primeira, "HTTP/1.1 200") && !strings.HasPrefix(primeira, "NOTIFY") {
		return false
	}
	p.com(ip, func(x *pista) {
		for _, l := range linhas[1:] {
			k, v, _ := strings.Cut(l, ":")
			v = strings.TrimSpace(v)
			switch strings.ToLower(strings.TrimSpace(k)) {
			case "server":
				if x.servidor == "" {
					x.servidor = v
				}
			case "st", "nt":
				if !slices.Contains(x.tipos, v) {
					x.tipos = append(x.tipos, v)
				}
			case "location":
				if !slices.Contains(x.locais, v) && len(x.locais) < 12 {
					x.locais = append(x.locais, v)
				}
			}
		}
	})
	return true
}

/* ───────────── mDNS ───────────── */

const (
	sRemoto    = "_androidtvremote2._tcp"
	sRemotoV1  = "_androidtvremote._tcp"
	sCast      = "_googlecast._tcp"
	sAmazon    = "_amzn-wplay._tcp"
	sAdb       = "_adb._tcp"
	sAdbTls    = "_adb-tls-connect._tcp"
	sAdbParear = "_adb-tls-pairing._tcp"
	sAirplay   = "_airplay._tcp"
)

var servicosMdns = []string{sRemoto, sRemotoV1, sCast, sAmazon, sAdb, sAdbTls, sAdbParear, sAirplay}

func perguntaMdns() [][]byte {
	var l [][]byte
	// Uma pergunta por pacote: há aparelho que só lê a primeira.
	for _, s := range servicosMdns {
		b := dnsmessage.NewBuilder(nil, dnsmessage.Header{})
		_ = b.StartQuestions()
		// 1<<15: "pode responder direto para mim".
		_ = b.Question(dnsmessage.Question{Name: dnsmessage.MustNewName(s + ".local."), Type: dnsmessage.TypePTR, Class: dnsmessage.ClassINET | 1<<15})
		if m, err := b.Finish(); err == nil {
			l = append(l, m)
		}
	}
	return l
}

func (p *Procurador) dns(ctx context.Context, redes []Rede, espera time.Duration, olhar func(string)) {
	grupo := &net.UDPAddr{IP: net.IPv4(224, 0, 0, 251), Port: 5353}
	avisar, esperar := umaVezPorIP(olhar)
	perguntar(ctx, redes, grupo, perguntaMdns(), espera, true, func(ip string, b []byte) {
		if p.anotarMdns(ip, b) {
			avisar(ip)
		}
	})
	esperar()
}

func (p *Procurador) anotarMdns(ip string, b []byte) bool {
	var m dnsmessage.Parser
	if h, err := m.Start(b); err != nil || !h.Response {
		return false
	}
	if m.SkipAllQuestions() != nil {
		return false
	}
	achados := map[string]*achado{} // serviço
	pega := func(nome string) *achado {
		nome = strings.TrimSuffix(nome, ".local.")
		for _, s := range servicosMdns {
			if antes, ok := strings.CutSuffix(nome, s); ok {
				a := achados[s]
				if a == nil {
					a = &achado{txt: map[string]string{}}
					achados[s] = a
				}
				if antes = strings.TrimSuffix(antes, "."); antes != "" {
					a.nome = antes
				}
				return a
			}
		}
		return nil
	}
	// As respostas e os extras (SRV e TXT costumam vir nos extras).
	parte := func(cabecalho func() (dnsmessage.ResourceHeader, error), pular func() error) {
		for {
			h, err := cabecalho()
			if err != nil {
				return
			}
			switch h.Type {
			case dnsmessage.TypePTR:
				r, err := m.PTRResource()
				if err != nil {
					return
				}
				if h.TTL > 0 {
					pega(r.PTR.String())
				}
			case dnsmessage.TypeSRV:
				r, err := m.SRVResource()
				if err != nil {
					return
				}
				if a := pega(h.Name.String()); a != nil && h.TTL > 0 {
					a.porta = int(r.Port)
				}
			case dnsmessage.TypeTXT:
				r, err := m.TXTResource()
				if err != nil {
					return
				}
				if a := pega(h.Name.String()); a != nil {
					for _, t := range r.TXT {
						if k, v, ok := strings.Cut(t, "="); ok {
							a.txt[k] = v
						}
					}
				}
			default:
				if pular() != nil {
					return
				}
			}
		}
	}
	parte(m.AnswerHeader, m.SkipAnswer)
	if m.SkipAllAnswers() == nil && m.SkipAllAuthorities() == nil {
		parte(m.AdditionalHeader, m.SkipAdditional)
	}
	if len(achados) == 0 {
		return false
	}
	p.com(ip, func(x *pista) {
		for s, a := range achados {
			velho := x.mdns[s]
			if a.nome == "" {
				a.nome = velho.nome
			}
			if a.porta == 0 {
				a.porta = velho.porta
			}
			if len(a.txt) == 0 {
				a.txt = velho.txt
			}
			x.mdns[s] = *a
		}
	})
	return true
}

// umaVezPorIP chama f no máximo uma vez a cada tanto por endereço, sem segurar a escuta.
func umaVezPorIP(f func(string)) (avisar func(string), esperar func()) {
	var mu sync.Mutex
	var wg sync.WaitGroup
	ultima := map[string]time.Time{}
	return func(ip string) {
		mu.Lock()
		defer mu.Unlock()
		if time.Since(ultima[ip]) < 700*time.Millisecond {
			return
		}
		ultima[ip] = time.Now()
		wg.Add(1)
		go func() { defer wg.Done(); f(ip) }()
	}, wg.Wait
}
