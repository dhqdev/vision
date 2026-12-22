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
	http   *http.Client
	cache  *cache.Cache[[]byte]
	failed *cache.Cache[error] // recent failures of catalogs/meta: answered at once for a short while
	// flaky: catalogs/meta that failed in the last FlakyTTL. Once their
	// failure memory is over, the next request does not wait for them again:
	// it gets the old error at once while a new attempt runs in the background.
	flaky   *cache.Cache[error]
	group   singleflight.Group
	timeout time.Duration
	// SlowTimeout is how long a request goes on after its caller stopped
	// waiting: an add-on that takes 20 s still lands in the cache, for the next
	// screen, instead of being thrown away and asked again forever.
	SlowTimeout time.Duration
	maxBody     int64
}

// FailureTTL is how long a failed catalog/meta request (timeout, 5xx, offline
// add-on) is answered from memory instead of waiting for the add-on again.
const FailureTTL = 90 * time.Second

// FlakyTTL is how long an add-on that failed keeps being retried only in the
// background (screens do not wait for it) until it answers again.
const FlakyTTL = 30 * time.Minute

// NewClient creates a client. httpClient should already enforce the SSRF policy.
func NewClient(httpClient *http.Client, c *cache.Cache[[]byte], timeout time.Duration) *Client {
	return &Client{http: httpClient, cache: c, failed: cache.New[error](2000), flaky: cache.New[error](2000), timeout: timeout, maxBody: 16 << 20}
}

// staleFor is how long, after its TTL, a response can still be served while a
// fresh copy is fetched in the background (catalogs and metadata barely change).
func staleFor(resource string) time.Duration {
	switch resource {
	case ResourceCatalog, ResourceAddonCatalog:
		return 24 * time.Hour
	case ResourceMeta:
		return 72 * time.Hour
	case ResourceSubtitles:
		return 6 * time.Hour
	}
	return 0 // streams: always fresh (links expire)
}

// rememberFailure tells whether an error is worth answering from memory for a
// while: the add-on is slow, down or broken (not a cancelled request).
func rememberFailure(err error) bool {
	if errors.Is(err, context.Canceled) || errors.Is(err, netguard.ErrBlocked) {
		return false
	}
	var ae *AddonError
	if errors.As(err, &ae) {
		return ae.Status == 0 || ae.Status >= 500 || ae.Status == http.StatusTooManyRequests
	}
	return errors.Is(err, ErrNotFound)
}

// CacheStats exposes cache counters.
func (c *Client) CacheStats() cache.Stats { return c.cache.Stats() }

// PurgeCache drops every cached response.
func (c *Client) PurgeCache() { c.cache.Purge(); c.failed.Purge() }

// FetchManifest downloads and lints a manifest (never cached).
func (c *Client) FetchManifest(ctx context.Context, transportURL string) (*Manifest, []byte, LintResult, error) {
	body, _, err := c.fetch(ctx, transportURL, c.timeout)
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
	_, _, err = c.fetch(ctx, u, c.timeout)
	return err
}

// GetURL fetches an absolute URL through the cache and singleflight group.
//
// Catalogs, metadata and subtitles are "stale-while-revalidate": once a
// response is past its TTL it is still answered at once while a fresh copy is
// fetched in the background, so screens never wait for an add-on they already
// heard from. Their failures are also remembered for FailureTTL, so an
// offline add-on does not make every screen wait for the timeout.
func (c *Client) GetURL(ctx context.Context, u, resource string) ([]byte, error) {
	if b, fresh, ok := c.cache.GetStale(u); ok {
		if !fresh {
			c.group.DoChan(u, func() (any, error) { return c.load(context.Background(), u, resource) })
		}
		return b, nil
	}
	swr := staleFor(resource) > 0
	if swr {
		if err, ok := c.failed.Get(u); ok {
			return nil, err
		}
		if err, ok := c.flaky.Get(u); ok {
			c.group.DoChan(u, func() (any, error) { return c.load(context.Background(), u, resource) })
			return nil, err
		}
	}
	if _, ok := ctx.Deadline(); !ok { // nobody waits longer than the normal timeout unless they say so
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, c.timeout)
		defer cancel()
	}
	ch := c.group.DoChan(u, func() (any, error) { return c.load(ctx, u, resource) })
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

// load fetches u and stores the answer (or, for cacheable resources, the failure).
func (c *Client) load(ctx context.Context, u, resource string) ([]byte, error) {
	// Detach from the first caller's cancellation so coalesced callers are not
	// failed by someone else's disconnect, but keep a hard timeout.
	body, hdr, err := c.fetch(context.WithoutCancel(ctx), u, max(c.timeout, c.SlowTimeout))
	if err != nil {
		if staleFor(resource) > 0 && rememberFailure(err) {
			c.failed.Set(u, err, FailureTTL)
			c.flaky.Set(u, err, FlakyTTL)
		}
		return nil, err
	}
	c.failed.Delete(u)
	c.flaky.Delete(u)
	if resource == ResourceCatalog {
		body = compactCatalog(body)
	}
	c.cache.SetStale(u, body, cacheTTL(resource, hdr.Get("Cache-Control")), staleFor(resource))
	return body, nil
}

// Warm fetches a resource into the cache without waiting for the answer to be
// used (background pre-loading of the home screen catalogs).
func (c *Client) Warm(ctx context.Context, transportURL string, p ResourcePath) error {
	u, err := BuildURL(transportURL, p)
	if err != nil {
		return err
	}
	_, err = c.GetURL(ctx, u, p.Resource)
	return err
}

// compactOver is the size from which a catalog is rewritten before it is cached.
const compactOver = 64 << 10

// compactCatalog drops from a catalog what the lists do not use: some add-ons
// send every episode of every series along with it (10 MB for 20 titles), and
// the cached body is decoded again on every screen.
func compactCatalog(body []byte) []byte {
	if len(body) < compactOver {
		return body
	}
	var r CatalogResponse
	if json.Unmarshal(body, &r) != nil || len(r.Metas) == 0 {
		return body
	}
	small, err := json.Marshal(r)
	if err != nil || len(small) >= len(body) {
		return body
	}
	return small
}

func (c *Client) fetch(ctx context.Context, u string, timeout time.Duration) ([]byte, http.Header, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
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
