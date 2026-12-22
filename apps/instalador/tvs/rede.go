package tvs

import (
	"context"
	"net"
	"net/netip"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/net/ipv4"
)

func itoa(n int) string { return strconv.Itoa(n) }

// Rede é uma ligação do computador com a casa: Wi-Fi ou cabo.
type Rede struct {
	Nome string
	IP   netip.Addr
	ifi  net.Interface
}

// MinhasRedes lista as ligações que podem ter TVs, as de verdade primeiro.
func MinhasRedes() []Rede {
	ifs, _ := net.Interfaces()
	var l, virtuais []Rede
	for _, i := range ifs {
		if i.Flags&net.FlagUp == 0 || i.Flags&(net.FlagLoopback|net.FlagPointToPoint) != 0 {
			continue
		}
		ends, _ := i.Addrs()
		for _, e := range ends {
			n, ok := e.(*net.IPNet)
			if !ok {
				continue
			}
			ip, ok := netip.AddrFromSlice(n.IP.To4())
			if !ok || !ip.IsPrivate() {
				continue
			}
			r := Rede{Nome: i.Name, IP: ip, ifi: i}
			if virtual(i.Name) {
				virtuais = append(virtuais, r)
			} else {
				l = append(l, r)
			}
		}
	}
	if len(l) == 0 {
		l = virtuais
	}
	return l[:min(len(l), 4)]
}

// virtual: rede de máquina virtual ou de Docker, onde não há TV nenhuma.
func virtual(nome string) bool {
	n := strings.ToLower(nome)
	for _, p := range []string{"docker", "br-", "veth", "virbr", "vmnet", "vboxnet", "virtualbox", "vmware", "vethernet", "wsl", "bridge1", "utun", "tailscale", "zt"} {
		if strings.HasPrefix(n, p) || (len(p) > 4 && strings.Contains(n, p)) {
			return true
		}
	}
	return false
}

// varrer bate nas portas de TV de cada endereço da rede (os 254 em volta do computador).
func (p *Procurador) varrer(ctx context.Context, redes []Rede, olhar func(string)) {
	vagas := make(chan struct{}, 220)
	var wg sync.WaitGroup
	feitas := map[netip.Prefix]bool{}
	for _, r := range redes {
		pre, err := r.IP.Prefix(24)
		if err != nil || feitas[pre] {
			continue
		}
		feitas[pre] = true
		for _, porta := range portasDeTv {
			for ip := pre.Addr().Next(); pre.Contains(ip.Next()); ip = ip.Next() {
				if ip == r.IP {
					continue
				}
				select {
				case vagas <- struct{}{}:
				case <-ctx.Done():
					wg.Wait()
					return
				}
				wg.Add(1)
				go func() {
					defer wg.Done()
					sim := bater(ctx, ip.String(), porta, esperaPorta)
					<-vagas
					if sim {
						p.com(ip.String(), func(x *pista) { x.portas[porta] = true })
						olhar(ip.String())
					}
				}()
			}
		}
	}
	wg.Wait()
}

// PortasAltas acha as portas da depuração sem fio quando a TV não as anuncia: elas ficam
// entre 30000 e 50000 e mudam a cada vez.
func PortasAltas(ctx context.Context, ip string) []int {
	var mu sync.Mutex
	var l []int
	vagas := make(chan struct{}, 400)
	var wg sync.WaitGroup
	for porta := 30000; porta < 50000 && ctx.Err() == nil; porta++ {
		vagas <- struct{}{}
		wg.Add(1)
		go func() {
			defer wg.Done()
			if bater(ctx, ip, porta, 600*time.Millisecond) {
				mu.Lock()
				l = append(l, porta)
				mu.Unlock()
			}
			<-vagas
		}()
	}
	wg.Wait()
	return l
}

// perguntar manda as mensagens para o grupo por todas as redes e entrega as respostas.
// Pergunta três vezes: UDP perde pacote, e TV em repouso demora a acordar o Wi-Fi.
func perguntar(ctx context.Context, redes []Rede, grupo *net.UDPAddr, mensagens [][]byte, espera time.Duration, tambemNoGrupo bool, aoResponder func(ip string, b []byte)) {
	fim := time.Now().Add(espera)
	var conexoes []*net.UDPConn
	for _, r := range redes {
		if c, err := net.ListenUDP("udp4", &net.UDPAddr{IP: r.IP.AsSlice()}); err == nil {
			_ = ipv4.NewPacketConn(c).SetMulticastInterface(&r.ifi)
			conexoes = append(conexoes, c)
		}
		if tambemNoGrupo {
			// Há TV que só responde para o grupo todo, na porta do mDNS.
			if c, err := net.ListenMulticastUDP("udp4", &r.ifi, grupo); err == nil {
				_ = ipv4.NewPacketConn(c).SetMulticastInterface(&r.ifi)
				conexoes = append(conexoes, c)
			}
		}
	}
	var wg sync.WaitGroup
	for _, c := range conexoes {
		parar := context.AfterFunc(ctx, func() { c.Close() })
		_ = c.SetReadDeadline(fim)
		wg.Add(2)
		go func() {
			defer wg.Done()
			for i := range 3 {
				if i > 0 {
					select {
					case <-time.After(espera / 4):
					case <-ctx.Done():
						return
					}
				}
				for _, m := range mensagens {
					_, _ = c.WriteToUDP(m, grupo)
				}
			}
		}()
		go func() {
			defer wg.Done()
			defer parar()
			defer c.Close()
			b := make([]byte, 9000)
			for {
				n, de, err := c.ReadFromUDP(b)
				if err != nil {
					if ctx.Err() != nil || time.Now().After(fim) {
						return
					}
					if ne, ok := err.(net.Error); ok && ne.Timeout() {
						return
					}
					// Windows: "porta inalcançável" de um envio anterior não encerra a escuta.
					time.Sleep(5 * time.Millisecond)
					continue
				}
				if ip := de.IP.To4(); ip != nil && Local(ip.String()) {
					aoResponder(ip.String(), append([]byte(nil), b[:n]...))
				}
			}
		}()
	}
	wg.Wait()
}
