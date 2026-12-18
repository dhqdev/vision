package stremio

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"golang.org/x/sync/singleflight"

	"github.com/dhqdev/vision/backend/internal/cache"
	"github.com/dhqdev/vision/backend/internal/netguard"
	"github.com/dhqdev/vision/backend/internal/version"
)

// ErrNotFound is returned when an add-on answers 404 for a resource.
var ErrNotFound = errors.New("resource not found")

// ErrInvalidManifest is returned when a manifest fails validation.
var ErrInvalidManifest = errors.New("invalid manifest")

// AddonError describes a failed add-on request.
type AddonError struct {
	Status  int
	Message string
}

func (e *AddonError) Error() string {
	if e.Status > 0 {
		return fmt.Sprintf("add-on returned HTTP %d: %s", e.Status, e.Message)
	}
	return e.Message
}

// Client performs add-on requests with caching and request coalescing.
type Client struct {
	http    *http.Client
	cache   *cache.Cache[[]byte]
	group   singleflight.Group
	timeout time.Duration
	maxBody int64
}

// NewClient creates a client. httpClient should already enforce the SSRF policy.
func NewClient(httpClient *http.Client, c *cache.Cache[[]byte], timeout time.Duration) *Client {
	return &Client{http: httpClient, cache: c, timeout: timeout, maxBody: 16 << 20}
}

// CacheStats exposes cache counters.
func (c *Client) CacheStats() cache.Stats { return c.cache.Stats() }

// PurgeCache drops every cached response.
func (c *Client) PurgeCache() { c.cache.Purge() }

// FetchManifest downloads and lints a manifest (never cached).
func (c *Client) FetchManifest(ctx context.Context, transportURL string) (*Manifest, []byte, LintResult, error) {
	body, _, err := c.fetch(ctx, transportURL)
	if err != nil {
		return nil, nil, LintResult{}, err
	}
	m, lint := LintManifest(body)
	if !lint.Valid {
		return nil, body, lint, fmt.Errorf("%w: %s", ErrInvalidManifest, strings.Join(lint.Errors, "; "))
	}
	return m, body, lint, nil
}

// Get requests a resource and decodes it into out, using the cache.
func (c *Client) Get(ctx context.Context, transportURL string, p ResourcePath, out any) error {
	u, err := BuildURL(transportURL, p)
	if err != nil {
		return err
	}
	body, err := c.GetURL(ctx, u, p.Resource)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(body, out); err != nil {
		return &AddonError{Message: "invalid JSON response: " + err.Error()}
	}
	return nil
}

// Send performs an uncached request whose response is ignored (player and
// library events).
func (c *Client) Send(ctx context.Context, transportURL string, p ResourcePath) error {
	u, err := BuildURL(transportURL, p)
	if err != nil {
		return err
	}
	_, _, err = c.fetch(ctx, u)
	return err
}

// GetURL fetches an absolute URL through the cache and singleflight group.
func (c *Client) GetURL(ctx context.Context, u, resource string) ([]byte, error) {
	if b, ok := c.cache.Get(u); ok {
		return b, nil
	}
	ch := c.group.DoChan(u, func() (any, error) {
		// Detach from the first caller's cancellation so coalesced callers are not
		// failed by someone else's disconnect, but keep a hard timeout.
		fctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), c.timeout)
		defer cancel()
		body, hdr, err := c.fetch(fctx, u)
		if err != nil {
			return nil, err
		}
		c.cache.Set(u, body, cacheTTL(resource, hdr.Get("Cache-Control")))
		return body, nil
	})
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case r := <-ch:
		if r.Err != nil {
			return nil, r.Err
		}
		return r.Val.([]byte), nil
	}
}

func (c *Client) fetch(ctx context.Context, u string) ([]byte, http.Header, error) {
	ctx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, nil, err
	}
	req.Header.Set("User-Agent", version.UserAgent())
	req.Header.Set("Accept", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		if errors.Is(err, netguard.ErrBlocked) {
			return nil, nil, netguard.ErrBlocked
		}
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, nil, &AddonError{Message: "timeout"}
		}
		return nil, nil, &AddonError{Message: sanitizeErr(err)}
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound {
		return nil, resp.Header, ErrNotFound
	}
	if resp.StatusCode != http.StatusOK {
		return nil, resp.Header, &AddonError{Status: resp.StatusCode, Message: http.StatusText(resp.StatusCode)}
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, c.maxBody+1))
	if err != nil {
		return nil, resp.Header, &AddonError{Message: "read body: " + sanitizeErr(err)}
	}
	if int64(len(body)) > c.maxBody {
		return nil, resp.Header, &AddonError{Message: "response too large"}
	}
	return body, resp.Header, nil
}

// urlInErr matches URLs inside error messages so secrets in add-on URLs are not leaked.
var urlInErr = regexp.MustCompile(`"?https?://[^\s"]+"?`)

func sanitizeErr(err error) string {
	return urlInErr.ReplaceAllStringFunc(err.Error(), func(s string) string {
		return RedactURL(strings.Trim(s, `"`))
	})
}

// cacheTTL derives a TTL from Cache-Control, bounded per resource type.
func cacheTTL(resource, cacheControl string) time.Duration {
	def, minTTL, maxTTL := 30*time.Minute, time.Minute, 6*time.Hour
	switch resource {
	case ResourceStream:
		def, minTTL, maxTTL = 5*time.Minute, 30*time.Second, 30*time.Minute
	case ResourceMeta:
		def, minTTL, maxTTL = 2*time.Hour, 5*time.Minute, 24*time.Hour
	case ResourceSubtitles:
		def, minTTL, maxTTL = 30*time.Minute, time.Minute, 6*time.Hour
	case ResourceAddonCatalog:
		def, minTTL, maxTTL = 6*time.Hour, 10*time.Minute, 24*time.Hour
	}
	ttl := def
	for _, part := range strings.Split(cacheControl, ",") {
		part = strings.TrimSpace(strings.ToLower(part))
		if strings.HasPrefix(part, "max-age=") {
			if n, err := strconv.Atoi(strings.TrimPrefix(part, "max-age=")); err == nil {
				ttl = time.Duration(n) * time.Second
			}
		}
		if part == "no-store" || part == "no-cache" {
			ttl = minTTL
		}
	}
	if ttl < minTTL {
		ttl = minTTL
	}
	if ttl > maxTTL {
		ttl = maxTTL
	}
	return ttl
}

// ProbeResult is the raw outcome of a health-check request.
type ProbeResult struct {
	Status    int    // HTTP status; 0 when the request did not complete
	LatencyMs int64  // time until the body was read (or the error)
	Body      []byte // response body when Status is 200
	Error     string // empty on HTTP 200; URLs are redacted
}

// Probe performs an uncached GET and reports the HTTP status, latency and
// body, for the add-on health checks of the super admin panel.
func (c *Client) Probe(ctx context.Context, u string) ProbeResult {
	start := time.Now()
	ctx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()
	res := ProbeResult{}
	done := func() ProbeResult { res.LatencyMs = time.Since(start).Milliseconds(); return res }
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		res.Error = sanitizeErr(err)
		return done()
	}
	req.Header.Set("User-Agent", version.UserAgent())
	req.Header.Set("Accept", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		switch {
		case errors.Is(err, netguard.ErrBlocked):
			res.Error = netguard.ErrBlocked.Error()
		case errors.Is(err, context.DeadlineExceeded):
			res.Error = "timeout"
		default:
			res.Error = sanitizeErr(err)
		}
		return done()
	}
	defer resp.Body.Close()
	res.Status = resp.StatusCode
	if resp.StatusCode != http.StatusOK {
		res.Error = http.StatusText(resp.StatusCode)
		io.Copy(io.Discard, io.LimitReader(resp.Body, 64<<10))
		return done()
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, c.maxBody+1))
	switch {
	case err != nil:
		res.Error = "read body: " + sanitizeErr(err)
	case int64(len(body)) > c.maxBody:
		res.Error = "response too large"
	default:
		res.Body = body
	}
	return done()
}
