package netguard

import (
	"context"
	"net"
	"net/url"
	"testing"
)

func TestAllowed(t *testing.T) {
	strict := Policy{}
	lan := Policy{AllowPrivate: true}
	dev := Policy{AllowPrivate: true, AllowLoopback: true}
	cases := []struct {
		ip               string
		strict, lan, dev bool
	}{
		{"8.8.8.8", true, true, true},
		{"2606:4700:4700::1111", true, true, true},
		{"192.168.1.10", false, true, true},
		{"10.0.0.5", false, true, true},
		{"100.64.1.1", false, true, true},
		{"fd00::1", false, true, true},
		{"127.0.0.1", false, false, true},
		{"::1", false, false, true},
		{"169.254.169.254", false, false, false}, // cloud metadata: always blocked
		{"fe80::1", false, false, false},
		{"0.0.0.0", false, false, false},
		{"224.0.0.1", false, false, false},
	}
	for _, c := range cases {
		ip := net.ParseIP(c.ip)
		if got := strict.Allowed(ip); got != c.strict {
			t.Errorf("strict %s = %v", c.ip, got)
		}
		if got := lan.Allowed(ip); got != c.lan {
			t.Errorf("lan %s = %v", c.ip, got)
		}
		if got := dev.Allowed(ip); got != c.dev {
			t.Errorf("dev %s = %v", c.ip, got)
		}
	}
}

func TestCheckURL(t *testing.T) {
	p := Policy{AllowPrivate: true}
	for _, raw := range []string{"http://127.0.0.1:8080/manifest.json", "http://169.254.169.254/latest/meta-data", "file:///etc/passwd", "gopher://x"} {
		u, _ := url.Parse(raw)
		if err := p.CheckURL(context.Background(), u); err == nil {
			t.Errorf("%s should be blocked", raw)
		}
	}
	u, _ := url.Parse("http://192.168.0.2:7000/manifest.json")
	if err := p.CheckURL(context.Background(), u); err != nil {
		t.Errorf("LAN add-on blocked: %v", err)
	}
}
