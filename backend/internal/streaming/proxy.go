package streaming

import (
	"bufio"
	"bytes"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"

	"github.com/dhqdev/vision/backend/internal/version"
)

// Proxy relays HTTP media through the server. It applies add-on
// proxyHeaders, forwards Range requests, makes any stream CORS-friendly and
// rewrites HLS playlists so segments also go through the proxy.
type Proxy struct {
	client *http.Client // must enforce the SSRF policy
	signer *Signer
}

// NewProxy creates the proxy.
func NewProxy(client *http.Client, signer *Signer) *Proxy {
	return &Proxy{client: client, signer: signer}
}

var forwardRequestHeaders = []string{"Range", "If-Range", "If-Modified-Since", "If-None-Match", "Accept"}
var forwardResponseHeaders = []string{"Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "Last-Modified", "ETag", "Cache-Control", "Expires"}

// hopHeaders must never be overridden by add-ons.
var forbiddenOverride = map[string]bool{"host": true, "content-length": true, "transfer-encoding": true, "connection": true}

// ServeHTTP proxies the URL in the (already verified) query: u = target,
// h = "Name:value" request headers, r = "Name:value" response headers.
func (p *Proxy) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	target := q.Get("u")
	tu, err := url.Parse(target)
	if err != nil || (tu.Scheme != "http" && tu.Scheme != "https") {
		http.Error(w, "invalid target url", http.StatusBadRequest)
		return
	}
	method := http.MethodGet
	if r.Method == http.MethodHead {
		method = http.MethodHead
	}
	req, err := http.NewRequestWithContext(r.Context(), method, target, nil)
	if err != nil {
		http.Error(w, "invalid target url", http.StatusBadRequest)
		return
	}
	for _, h := range forwardRequestHeaders {
		if v := r.Header.Get(h); v != "" {
			req.Header.Set(h, v)
		}
	}
	req.Header.Set("User-Agent", version.UserAgent())
	for _, kv := range q["h"] {
		if k, v, ok := strings.Cut(kv, ":"); ok && !forbiddenOverride[strings.ToLower(strings.TrimSpace(k))] {
			req.Header.Set(strings.TrimSpace(k), strings.TrimSpace(v))
		}
	}
	resp, err := p.client.Do(req)
	if err != nil {
		if r.Context().Err() != nil {
			return
		}
		http.Error(w, "upstream error", http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()

	if isPlaylist(resp, tu) && method == http.MethodGet && resp.StatusCode == http.StatusOK {
		body, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
		if err != nil {
			http.Error(w, "upstream read error", http.StatusBadGateway)
			return
		}
		rewritten := p.rewritePlaylist(body, resp.Request.URL, q["h"])
		w.Header().Set("Content-Type", "application/vnd.apple.mpegurl")
		w.Header().Set("Cache-Control", "no-cache")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(rewritten)
		return
	}

	for _, h := range forwardResponseHeaders {
		if v := resp.Header.Get(h); v != "" {
			w.Header().Set(h, v)
		}
	}
	for _, kv := range q["r"] {
		if k, v, ok := strings.Cut(kv, ":"); ok && !forbiddenOverride[strings.ToLower(strings.TrimSpace(k))] {
			w.Header().Set(strings.TrimSpace(k), strings.TrimSpace(v))
		}
	}
	if w.Header().Get("Accept-Ranges") == "" && resp.StatusCode == http.StatusPartialContent {
		w.Header().Set("Accept-Ranges", "bytes")
	}
	w.WriteHeader(resp.StatusCode)
	if method == http.MethodGet {
		buf := make([]byte, 256<<10)
		_, _ = io.CopyBuffer(w, resp.Body, buf)
	}
}

func isPlaylist(resp *http.Response, u *url.URL) bool {
	ct := strings.ToLower(resp.Header.Get("Content-Type"))
	if strings.Contains(ct, "mpegurl") {
		return true
	}
	return strings.HasSuffix(strings.ToLower(u.Path), ".m3u8")
}

var uriAttr = regexp.MustCompile(`URI="([^"]+)"`)

// rewritePlaylist points every URI of an HLS playlist to the proxy.
func (p *Proxy) rewritePlaylist(body []byte, base *url.URL, headers []string) []byte {
	proxied := func(ref string) string {
		ref = strings.TrimSpace(ref)
		if ref == "" || strings.HasPrefix(ref, "data:") {
			return ref
		}
		abs, err := base.Parse(ref)
		if err != nil {
			return ref
		}
		q := url.Values{"u": {abs.String()}}
		for _, h := range headers {
			q.Add("h", h)
		}
		return p.signer.Sign("/api/stream/proxy", q)
	}
	var out bytes.Buffer
	sc := bufio.NewScanner(bytes.NewReader(body))
	sc.Buffer(make([]byte, 64<<10), 4<<20)
	for sc.Scan() {
		line := sc.Text()
		trimmed := strings.TrimSpace(line)
		switch {
		case trimmed == "":
			out.WriteString(line)
		case strings.HasPrefix(trimmed, "#"):
			out.WriteString(uriAttr.ReplaceAllStringFunc(line, func(m string) string {
				sub := uriAttr.FindStringSubmatch(m)
				return `URI="` + proxied(sub[1]) + `"`
			}))
		default:
			out.WriteString(proxied(trimmed))
		}
		out.WriteByte('\n')
	}
	return out.Bytes()
}
