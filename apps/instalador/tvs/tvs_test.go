package tvs

import (
	"testing"

	"golang.org/x/net/dns/dnsmessage"
)

func resposta(t *testing.T, servico, nome string, porta uint16, txt ...string) []byte {
	t.Helper()
	b := dnsmessage.NewBuilder(nil, dnsmessage.Header{Response: true, Authoritative: true})
	b.EnableCompression()
	s := dnsmessage.MustNewName(servico + ".local.")
	n := dnsmessage.MustNewName(nome + "." + servico + ".local.")
	h := func(n dnsmessage.Name) dnsmessage.ResourceHeader {
		return dnsmessage.ResourceHeader{Name: n, Class: dnsmessage.ClassINET, TTL: 120}
	}
	certo := func(err error) {
		if err != nil {
			t.Fatal(err)
		}
	}
	certo(b.StartAnswers())
	certo(b.PTRResource(h(s), dnsmessage.PTRResource{PTR: n}))
	certo(b.StartAdditionals())
	certo(b.SRVResource(h(n), dnsmessage.SRVResource{Port: porta, Target: dnsmessage.MustNewName("Android.local.")}))
	if len(txt) > 0 {
		certo(b.TXTResource(h(n), dnsmessage.TXTResource{TXT: txt}))
	}
	certo(b.AResource(h(dnsmessage.MustNewName("Android.local.")), dnsmessage.AResource{A: [4]byte{192, 168, 0, 9}}))
	m, err := b.Finish()
	certo(err)
	return m
}

func TestReconheceCadaTv(t *testing.T) {
	const ip = "192.168.0.9"
	ssdp := func(servidor, st string) func(*Procurador) {
		return func(p *Procurador) {
			p.anotarSsdp(ip, "HTTP/1.1 200 OK\r\nSERVER: "+servidor+"\r\nST: "+st+"\r\nLOCATION: http://192.168.0.9:1/\r\n\r\n")
		}
	}
	mdns := func(b []byte) func(*Procurador) { return func(p *Procurador) { p.anotarMdns(ip, b) } }
	portas := func(l ...int) func(*Procurador) {
		return func(p *Procurador) {
			p.com(ip, func(x *pista) {
				for _, n := range l {
					x.portas[n] = true
				}
			})
		}
	}
	conta := func(nome, marca, modelo string) func(*Procurador) {
		return func(p *Procurador) {
			p.com(ip, func(x *pista) { x.nome, x.marca, x.modelo, x.temEureka = nome, marca, modelo, true })
		}
	}
	versao := func(v string) func(*Procurador) {
		return func(p *Procurador) { p.com(ip, func(x *pista) { x.versao = v }) }
	}
	for _, c := range []struct {
		quem  string
		dicas []func(*Procurador)
		quer  Tv
		nao   bool
	}{
		{"Google TV com o Cast", []func(*Procurador){mdns(resposta(t, sRemoto, "TV da Sala", 6466)), mdns(resposta(t, sCast, "BRAVIA-x", 8009, "fn=TV da Sala", "md=BRAVIA 4K VH21"))},
			Tv{Tipo: Android, Nome: "TV da Sala", Modelo: "BRAVIA 4K VH21"}, false},
		{"Android com a depuração ligada", []func(*Procurador){portas(5555, 6466), conta("Quarto", "TCL", "Smart TV Pro")},
			Tv{Tipo: Android, Nome: "Quarto", Marca: "TCL", Modelo: "Smart TV Pro", Aberta: true}, false},
		{"TV Box só com o ADB", []func(*Procurador){portas(5555)}, Tv{Tipo: Android, Nome: "TV Android", Aberta: true}, false},
		{"depuração sem fio", []func(*Procurador){mdns(resposta(t, sAdbTls, "adb-ABC-xyz", 37123)), mdns(resposta(t, sAdbParear, "adb-ABC-xyz", 41007))},
			Tv{Tipo: Android, Nome: "TV Android", PortaSemFio: 37123, PortaParear: 41007}, false},
		{"Fire TV", []func(*Procurador){mdns(resposta(t, sAmazon, "amzn.dmgr:1", 38000, "n=Fire TV do João"))}, Tv{Tipo: Fire, Nome: "Fire TV do João"}, false},
		{"Fire TV pelo modelo", []func(*Procurador){portas(5555), conta("Stick", "Amazon", "AFTSSS")}, Tv{Tipo: Fire, Nome: "Stick", Marca: "Amazon", Modelo: "AFTSSS", Aberta: true}, false},
		{"LG", []func(*Procurador){ssdp("WebOS/4.1.0 UPnP/1.0", "urn:lge-com:service:webos-second-screen:1"), conta("[LG] webOS TV UK6510", "LG Electronics.", "UK6510")},
			Tv{Tipo: LG, Nome: "webOS TV UK6510", Marca: "LG", Modelo: "UK6510", Ano: 2018, Antiga: true}, false},
		{"LG nova, pelo que ela contou", []func(*Procurador){portas(3001, 9922), conta("LG da sala", "LG Electronics", "OLED55C1PSA"), versao("6.3.2")},
			Tv{Tipo: LG, Nome: "LG da sala", Marca: "LG", Modelo: "OLED55C1PSA", Versao: "6.3.2", Ano: 2021, Aberta: true}, false},
		{"LG antiga sem modelo", []func(*Procurador){portas(3000, 3001, 9922), versao("3.9.0")}, Tv{Tipo: LG, Nome: "TV LG", Marca: "LG", Versao: "3.9.0", Antiga: true, Aberta: true}, false},
		{"LG em modo desenvolvedor", []func(*Procurador){portas(3000, 3001, 9922)}, Tv{Tipo: LG, Nome: "TV LG", Marca: "LG", Aberta: true}, false},
		{"Samsung", []func(*Procurador){ssdp("Samsung-Linux/4.0 UPnP/1.0", "urn:dial-multiscreen-org:service:dial:1")}, Tv{Tipo: Samsung, Nome: "TV Samsung", Marca: "Samsung"}, false},
		{"Roku", []func(*Procurador){ssdp("Roku/12.0 UPnP/1.0 Roku/12.0", "roku:ecp")}, Tv{Tipo: Roku, Nome: "TV Roku"}, false},
		{"Chromecast antigo", []func(*Procurador){mdns(resposta(t, sCast, "Chromecast-1", 8009, "fn=Sala", "md=Chromecast"))}, Tv{Tipo: Cast, Nome: "Sala", Modelo: "Chromecast"}, false},
		{"Chromecast com Google TV", []func(*Procurador){mdns(resposta(t, sCast, "Chromecast-1", 8009, "fn=Sala", "md=Chromecast HD"))}, Tv{Tipo: Android, Nome: "Sala", Modelo: "Chromecast HD"}, false},
		{"caixa de som não é TV", []func(*Procurador){mdns(resposta(t, sCast, "Google-Home-1", 8009, "fn=Cozinha", "md=Google Home Mini"))}, Tv{}, true},
		{"roteador não é TV", []func(*Procurador){ssdp("Linux UPnP/1.0 Roteador", "urn:schemas-upnp-org:device:InternetGatewayDevice:1")}, Tv{}, true},
		{"impressora com página não é TV", []func(*Procurador){portas(3000)}, Tv{}, true},
	} {
		p := Novo()
		for _, d := range c.dicas {
			d(p)
		}
		c.quer.IP = ip
		tv, ok := p.Uma(ip)
		if ok == c.nao || (ok && tv != c.quer) {
			t.Errorf("%s:\n  veio %+v (%v)\n  quer %+v", c.quem, tv, ok, c.quer)
		}
	}
}

func TestSoAceitaEnderecoDeCasa(t *testing.T) {
	for ip, quer := range map[string]bool{"192.168.0.2": true, "10.1.2.3": true, "172.16.0.9": true, "8.8.8.8": false, "banana": false, "127.0.0.1": false, "": false, "::1": false} {
		if Local(ip) != quer {
			t.Errorf("Local(%q) = %v", ip, !quer)
		}
	}
}

func TestDescricaoDaTv(t *testing.T) {
	xml := "<root><device><friendlyName>[LG] webOS TV &amp; Sala</friendlyName><modelName>OLED55C1</modelName></device></root>"
	if n := etiqueta(xml, "friendlyName"); limparNome(n) != "webOS TV & Sala" {
		t.Error(n)
	}
	if etiqueta(xml, "manufacturer") != "" {
		t.Error("inventou o fabricante")
	}
}

func TestAnoDaLG(t *testing.T) {
	for nome, quer := range map[string]int{
		"32LB650V": 2014, "49UB8500": 2014, "43LF5900": 2015, "55UF8507": 2015, "55EG9109": 2015, "55EC930V": 2014,
		"43LH5700": 2016, "49UH6100": 2016, "OLED55B6P": 2016, "[LG] webOS TV OLED65C7P": 2017, "43UJ6525": 2017, "55SJ8000": 2017,
		"43UK6510PSF": 2018, "32LK615BPSB": 2018, "OLED55C8PSA": 2018, "webOS TV UM7300PSA": 2019, "50UM7510PSB": 2019, "OLED55E9PSA": 2019,
		"55UN7310PSC": 2020, "OLED48CXPSB": 2020, "50UP7750PSB": 2021, "OLED55C1PSA": 2021, "50UQ8050PSB": 2022, "OLED42C2PSA": 2022, "55UR8750PSA": 2023, "OLED55C3PSA": 2023,
		"webOS TV": 0, "LG da sala": 0, "": 0, "Smart TV Pro": 0,
	} {
		if n := anoLG(nome); n != quer {
			t.Errorf("%q: %d, queria %d", nome, n, quer)
		}
	}
}
