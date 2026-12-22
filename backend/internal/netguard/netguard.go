// Package netguard builds HTTP clients that refuse to reach dangerous network
// destinations (SSRF protection).
//
// Add-on URLs and stream URLs come from users and third-party add-ons, and the
// server fetches them. Without a guard, anyone able to install an add-on could
// make the server call loopback services or cloud metadata endpoints
// (169.254.169.254 on AWS, Oracle Cloud, GCP...).
package netguard

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"syscall"
	"time"
)

// ErrBlocked is returned when a destination is not allowed.
var ErrBlocked = errors.New("destination address is not allowed")

// Policy decides which IP ranges may be dialed.
type Policy struct {
	AllowPrivate  bool // RFC1918, CGNAT and IPv6 ULA (home networks, docker networks)
	AllowLoopback bool // 127.0.0.0/8 and ::1 (tests, local development)
}

var cgnat = mustCIDR("100.64.0.0/10")

func mustCIDR(s string) *net.IPNet {
	_, n, err := net.ParseCIDR(s)
	if err != nil {
		panic(err)
	}
	return n
}

// Allowed reports whether ip may be contacted under the policy.
func (p Policy) Allowed(ip net.IP) bool {
	if ip == nil {
		return false
	}
	switch {
	case ip.IsUnspecified(), ip.IsMulticast(), ip.IsLinkLocalUnicast(), ip.IsLinkLocalMulticast(), ip.IsInterfaceLocalMulticast():
		return false // link-local covers 169.254.169.254 metadata services
	case ip.IsLoopback():
		return p.AllowLoopback
	case ip.IsPrivate(), cgnat.Contains(ip):
		return p.AllowPrivate
	}
	return true
}

// CheckURL validates scheme and resolves the host, rejecting forbidden targets.
func (p Policy) CheckURL(ctx context.Context, u *url.URL) error {
	if u.Scheme != "http" && u.Scheme != "https" {
		return fmt.Errorf("%w: unsupported scheme %q", ErrBlocked, u.Scheme)
	}
	host := u.Hostname()
	if host == "" {
		return fmt.Errorf("%w: empty host", ErrBlocked)
	}
	if strings.EqualFold(host, "localhost") || strings.HasSuffix(strings.ToLower(host), ".localhost") {
		if !p.AllowLoopback {
			return fmt.Errorf("%w: %s", ErrBlocked, host)
		}
		return nil
	}
	if ip := net.ParseIP(host); ip != nil {
		if !p.Allowed(ip) {
			return fmt.Errorf("%w: %s", ErrBlocked, host)
		}
		return nil
	}
	ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil {
		// Resolution can legitimately fail when traffic goes through an HTTP proxy
		// that resolves names itself; the dialer check still applies to direct dials.
		if proxyConfigured() {
			return nil
		}
		return fmt.Errorf("resolve %s: %w", host, err)
	}
	for _, ip := range ips {
		if !p.Allowed(ip.IP) {
			return fmt.Errorf("%w: %s resolves to %s", ErrBlocked, host, ip.IP)
		}
	}
	return nil
}

// proxyAddrs returns host:port of configured HTTP(S) proxies, which are always dialable.
func proxyAddrs() map[string]bool {
	out := map[string]bool{}
	for _, k := range []string{"HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"} {
		if v := os.Getenv(k); v != "" {
			if u, err := url.Parse(v); err == nil && u.Host != "" {
				host := u.Host
				if u.Port() == "" {
					if u.Scheme == "https" {
						host += ":443"
					} else {
						host += ":80"
					}
				}
				out[host] = true
			}
		}
	}
	return out
}

func proxyConfigured() bool { return len(proxyAddrs()) > 0 }

// Dialer returns a net.Dialer whose Control hook enforces the policy on the
// final IP actually dialed (defeats DNS rebinding for direct connections).
func (p Policy) Dialer() *net.Dialer {
	proxies := proxyAddrs()
	return &net.Dialer{
		Timeout:   15 * time.Second,
		KeepAlive: 30 * time.Second,
		Control: func(network, address string, _ syscall.RawConn) error {
			if proxies[address] {
				return nil
			}
			host, _, err := net.SplitHostPort(address)
			if err != nil {
				return err
			}
			if !p.Allowed(net.ParseIP(host)) {
				return fmt.Errorf("%w: %s", ErrBlocked, host)
			}
			return nil
		},
	}
}

// guardedTransport validates each request URL (and every redirect hop) before sending.
type guardedTransport struct {
	policy Policy
	next   http.RoundTripper
}

func (t *guardedTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	if err := t.policy.CheckURL(r.Context(), r.URL); err != nil {
		return nil, err
	}
	return t.next.RoundTrip(r)
}

// NewClient returns an HTTP client with the policy applied. timeout 0 means no
// overall timeout (needed for long media streams; use contexts instead).
func NewClient(p Policy, timeout time.Duration) *http.Client {
	tr := &http.Transport{
		Proxy:                 http.ProxyFromEnvironment,
		DialContext:           p.Dialer().DialContext,
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          100,
		MaxIdleConnsPerHost:   10,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
		ResponseHeaderTimeout: max(30*time.Second, timeout),
		ExpectContinueTimeout: time.Second,
	}
	return &http.Client{
		Timeout:   timeout,
		Transport: &guardedTransport{policy: p, next: tr},
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 10 {
				return errors.New("too many redirects")
			}
			return nil
		},
	}
}
