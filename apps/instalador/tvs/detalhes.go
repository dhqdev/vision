package tvs

import (
	"cmp"
	"context"
	"crypto/tls"
	"encoding/json"
	"html"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/dhqdev/vision/apps/instalador/outras"
)

// As perguntas feitas direto à TV, na rede de casa: sem proxy, e sem conferir o
// certificado (cada TV faz o seu).
var direto = &http.Client{
	Timeout: 2500 * time.Millisecond,
	Transport: &http.Transport{
		Proxy:           nil,
		TLSClientConfig: &tls.Config{InsecureSkipVerify: true}, //nolint:gosec
	},
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

func pegar(ctx context.Context, endereco string) []byte {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endereco, nil)
	if err != nil {
		return nil
	}
	r, err := direto.Do(req)
	if err != nil {
		return nil
	}
	defer r.Body.Close()
	b, err := io.ReadAll(io.LimitReader(r.Body, 512<<10))
	if err != nil || r.StatusCode != http.StatusOK {
		return nil
	}
	return b
}

// olhar pergunta à TV o nome e o modelo dela. Diz se há uma TV nesse endereço.
func (p *Procurador) olhar(ctx context.Context, ip string) bool {
	var locais []string
	var samsung, cast, ja bool
	p.com(ip, func(x *pista) {
		if ja = x.olhou && x.nome != ""; ja {
			return
		}
		x.olhou = true
		locais = append(locais, x.locais...)
		samsung = x.portas[portaSam] || strings.Contains(strings.ToLower(x.servidor), "samsung") || strings.Contains(strings.ToLower(x.servidor), "tizen") || x.temTipo("samsung.com")
		_, noMdns := x.mdns[sCast]
		cast = x.portas[portaCast] || noMdns
	})
	if !ja {
		if cast {
			if nome, marca, modelo, ok := eureka(ctx, ip); ok {
				p.com(ip, func(x *pista) {
					x.temEureka = true
					x.nome, x.marca, x.modelo = cmp.Or(x.nome, nome), cmp.Or(x.marca, marca), cmp.Or(x.modelo, modelo)
				})
			}
		}
		if samsung {
			if nome, modelo, ano, ok := infoSamsung(ctx, ip); ok {
				p.com(ip, func(x *pista) { x.nome, x.marca, x.modelo, x.ano = nome, "Samsung", modelo, ano })
			}
		}
		for _, l := range locais {
			// Só segue endereços da própria TV que respondeu.
			if u, err := url.Parse(l); err != nil || u.Scheme != "http" || u.Hostname() != ip {
				continue
			}
			xml := string(pegar(ctx, l))
			nome := etiqueta(xml, "friendlyName")
			if nome == "" {
				continue
			}
			p.com(ip, func(x *pista) {
				x.nome = cmp.Or(x.nome, nome)
				x.modelo = cmp.Or(x.modelo, etiqueta(xml, "modelName"))
				x.marca = cmp.Or(x.marca, etiqueta(xml, "manufacturer"))
			})
			break
		}
	}
	_, ok := p.Uma(ip)
	return ok
}

// eureka: as TVs com Google Cast (todas as Android TV e Google TV) contam nome e modelo.
func eureka(ctx context.Context, ip string) (nome, marca, modelo string, ok bool) {
	var r struct {
		Name       string `json:"name"`
		DeviceInfo struct {
			Manufacturer string `json:"manufacturer"`
			ModelName    string `json:"model_name"`
		} `json:"device_info"`
	}
	for _, base := range []string{"https://" + ip + ":" + itoa(portaCastS), "http://" + ip + ":" + itoa(portaCast)} {
		b := pegar(ctx, base+"/setup/eureka_info?params=name,device_info")
		if json.Unmarshal(b, &r) == nil && r.Name != "" {
			return r.Name, r.DeviceInfo.Manufacturer, r.DeviceInfo.ModelName, true
		}
	}
	return "", "", "", false
}

func infoSamsung(ctx context.Context, ip string) (nome, modelo string, ano int, ok bool) {
	var r struct {
		// Model é a plataforma, que começa pelo ano: "17_KANTM_UHD".
		Device struct{ Name, ModelName, Model string } `json:"device"`
	}
	if json.Unmarshal(pegar(ctx, "http://"+ip+":"+itoa(portaSam)+"/api/v2/"), &r) != nil || r.Device.Name == "" {
		return "", "", 0, false
	}
	if a, _, ok := strings.Cut(r.Device.Model, "_"); ok && len(a) == 2 {
		if n, err := strconv.Atoi(a); err == nil && n >= 13 && n < 60 {
			ano = 2000 + n
		}
	}
	return html.UnescapeString(r.Device.Name), r.Device.ModelName, ano, true
}

// perguntarVersao pede à LG a versão do webOS dela, uma vez. Diz se descobriu.
func (p *Procurador) perguntarVersao(ctx context.Context, ip string) bool {
	if tv, ok := p.Uma(ip); !ok || tv.Tipo != LG || tv.Versao != "" {
		return false
	}
	ja := false
	p.com(ip, func(x *pista) { ja, x.perguntou = x.perguntou, true })
	if ja {
		return false
	}
	v := outras.VersaoLG(ctx, ip)
	p.com(ip, func(x *pista) { x.versao, x.perguntou = v, v != "" }) // sem resposta, pergunta na próxima volta
	return v != ""
}

// maior é o primeiro número da versão: 4 em "4.1.0" (0: não sei).
func maior(versao string) int {
	a, _, _ := strings.Cut(versao, ".")
	n, _ := strconv.Atoi(a)
	return n
}

// O ano está no nome do modelo: "43UK6510PSF" é de 2018, "OLED55B7" de 2017.
var (
	modeloLcd  = regexp.MustCompile(`(?i)(?:^|[^a-z])[ULS]([BCFGHJKMNPQRTA])\d{3,4}`)
	modeloOled = regexp.MustCompile(`(?i)OLED\d{2}[A-Z]([6-9X1-5])`)
	modeloEC   = regexp.MustCompile(`(?i)\d{2}E([CFG])\d{3,4}`)
	anosLG     = map[string]int{
		"B": 2014, "C": 2014, "F": 2015, "G": 2015, "H": 2016, "J": 2017, "K": 2018, "M": 2019, "N": 2020, "P": 2021, "Q": 2022, "R": 2023, "T": 2024, "A": 2025,
		"6": 2016, "7": 2017, "8": 2018, "9": 2019, "X": 2020, "1": 2021, "2": 2022, "3": 2023, "4": 2024, "5": 2025,
	}
)

func anoLG(nome string) int {
	for _, r := range []*regexp.Regexp{modeloOled, modeloEC, modeloLcd} {
		if m := r.FindStringSubmatch(nome); m != nil {
			return anosLG[strings.ToUpper(m[1])]
		}
	}
	return 0
}

func etiqueta(xml, nome string) string {
	_, resto, ok := strings.Cut(xml, "<"+nome+">")
	if !ok {
		return ""
	}
	v, _, ok := strings.Cut(resto, "</"+nome+">")
	if !ok {
		return ""
	}
	return strings.TrimSpace(html.UnescapeString(v))
}
