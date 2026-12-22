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
	"strings"
	"time"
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
			if nome, modelo, ok := infoSamsung(ctx, ip); ok {
				p.com(ip, func(x *pista) { x.nome, x.marca, x.modelo = nome, "Samsung", modelo })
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

func infoSamsung(ctx context.Context, ip string) (nome, modelo string, ok bool) {
	var r struct {
		Device struct{ Name, ModelName string } `json:"device"`
	}
	if json.Unmarshal(pegar(ctx, "http://"+ip+":"+itoa(portaSam)+"/api/v2/"), &r) != nil || r.Device.Name == "" {
		return "", "", false
	}
	return html.UnescapeString(r.Device.Name), r.Device.ModelName, true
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
