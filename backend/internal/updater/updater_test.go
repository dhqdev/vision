package updater

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

type memState struct {
	mu sync.Mutex
	m  map[string]string
}

func (s *memState) GetState(_ context.Context, k string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.m[k], nil
}

func (s *memState) SetState(_ context.Context, k, v string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.m[k] = v
	return nil
}

// fakeRegistry answers like ghcr.io: 401 with a Bearer challenge, an
// anonymous token, and the tags in two pages.
func fakeRegistry(t *testing.T, pages [][]string) (*httptest.Server, *int) {
	t.Helper()
	calls := 0
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/token":
			if r.URL.Query().Get("scope") != "repository:dhqdev/vision-api:pull" {
				http.Error(w, "bad scope", 400)
				return
			}
			_, _ = io.WriteString(w, `{"token":"anon"}`)
		case r.URL.Path == "/v2/dhqdev/vision-api/tags/list":
			calls++
			if r.Header.Get("Authorization") != "Bearer anon" {
				w.Header().Set("WWW-Authenticate", fmt.Sprintf(`Bearer realm="%s/token",service="ghcr.io",scope="repository:dhqdev/vision-api:pull"`, srv.URL))
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			page, _ := strconv.Atoi(r.URL.Query().Get("page"))
			if page+1 < len(pages) {
				w.Header().Set("Link", fmt.Sprintf(`</v2/dhqdev/vision-api/tags/list?n=1000&page=%d>; rel="next"`, page+1))
			}
			_, _ = fmt.Fprintf(w, `{"name":"dhqdev/vision-api","tags":["%s"]}`, strings.Join(pages[page], `","`))
		case strings.HasPrefix(r.URL.Path, "/repos/dhqdev/vision/releases/tags/"):
			_, _ = io.WriteString(w, `{"name":"Vision v0.10.0","body":"- painel novo","html_url":"https://github.com/dhqdev/vision/releases/tag/v0.10.0","published_at":"2026-12-20T10:00:00Z"}`)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	return srv, &calls
}

func newTest(t *testing.T, current string, dir string) (*Updater, *int) {
	srv, calls := fakeRegistry(t, [][]string{{"0.1.0", "latest", "0.9", "0.9.1"}, {"0.10.0", "0.2.0", "1.0.0-rc1", "sha-abc"}})
	u := New(Options{Image: "ghcr.io/dhqdev/vision-api:latest", Dir: dir, Current: current, AutoDefault: true, Repo: "dhqdev/vision", State: &memState{m: map[string]string{}}})
	u.o.registry, u.o.github = srv.URL, srv.URL
	return u, calls
}

func TestStatusFromPackages(t *testing.T) {
	ctx := context.Background()
	u, calls := newTest(t, "0.9.1", "")
	st := u.Status(ctx, false)
	if st.Error != "" || st.Latest == nil {
		t.Fatalf("status %+v", st)
	}
	// 0.10.0 beats 0.9.1 (numbers, not text); "latest", "0.9", rc and sha tags are ignored.
	if st.Latest.Version != "0.10.0" || st.Latest.Image != "ghcr.io/dhqdev/vision-api:0.10.0" || st.Image != "ghcr.io/dhqdev/vision-api" || !st.Available {
		t.Fatalf("latest %+v available=%v", st.Latest, st.Available)
	}
	if st.Latest.Name != "Vision v0.10.0" || !strings.Contains(st.Latest.Body, "painel novo") {
		t.Fatalf("release notes missing: %+v", st.Latest)
	}
	if st.CanUpdate || st.Mode != "" {
		t.Fatal("without webhook or updater service nothing can apply")
	}
	before := *calls
	u.Status(ctx, false)
	if *calls != before {
		t.Fatal("second check within 2 min should come from the cache")
	}
	u.Status(ctx, true)
	if *calls == before {
		t.Fatal("force should ask the registry again")
	}

	same, _ := newTest(t, "v0.10.0", "")
	if s := same.Status(ctx, false); s.Available {
		t.Fatal("same version is not an update")
	}
	dev, _ := newTest(t, "dev", "")
	if s := dev.Status(ctx, false); s.Available || !s.Dev {
		t.Fatalf("dev build: %+v", s)
	}
}

func TestApplyThroughUpdaterService(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	u, _ := newTest(t, "0.9.1", dir)
	if err := u.Apply(ctx); err != ErrNoWay {
		t.Fatalf("without the service: %v", err)
	}
	// The vision-updater service marks that it is alive.
	alive := func() {
		_ = os.WriteFile(filepath.Join(dir, "alive"), []byte(strconv.FormatInt(time.Now().Unix(), 10)), 0o644)
	}
	alive()
	_ = os.WriteFile(filepath.Join(dir, "state"), []byte("ok "+strconv.FormatInt(time.Now().Unix(), 10)+" vision_api atualizado"), 0o644)
	st := u.Status(ctx, false)
	if st.Mode != "atualizador" || !st.CanUpdate || !st.Updater.Alive || st.Updater.Last == nil || st.Updater.Last.Message != "vision_api atualizado" {
		t.Fatalf("status %+v", st)
	}
	// Automatic: asks once for 0.10.0, then waits for the service.
	if !u.Tick(ctx) {
		t.Fatal("tick should ask for the update")
	}
	if _, err := os.Stat(filepath.Join(dir, "request")); err != nil {
		t.Fatal("request file missing")
	}
	if u.Tick(ctx) {
		t.Fatal("pending request: must not ask again")
	}
	_ = os.Remove(filepath.Join(dir, "request"))
	if u.Tick(ctx) {
		t.Fatal("same version asked a moment ago: must not repeat")
	}
	// Turned off in the panel.
	_ = u.SetAuto(ctx, false)
	u.asked.version = ""
	if u.Auto(ctx) || u.Tick(ctx) {
		t.Fatal("auto off must not update")
	}
	// A stale "alive" means the service is gone.
	_ = os.WriteFile(filepath.Join(dir, "alive"), []byte(strconv.FormatInt(time.Now().Add(-5*time.Minute).Unix(), 10)), 0o644)
	if u.Mode() != "" {
		t.Fatal("stale service should not count")
	}
}

func TestApplyWebhook(t *testing.T) {
	hits := 0
	hook := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost {
			hits++
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer hook.Close()
	u := New(Options{Image: "ghcr.io/dhqdev/vision-api", Webhook: hook.URL})
	if err := u.Apply(context.Background()); err != nil || hits != 1 {
		t.Fatalf("webhook: err=%v hits=%d", err, hits)
	}
}

func TestSplitImageAndVersions(t *testing.T) {
	for in, want := range map[string]string{
		"ghcr.io/dhqdev/vision-api:latest":     "ghcr.io dhqdev/vision-api",
		"ghcr.io/dhqdev/vision-api@sha256:abc": "ghcr.io dhqdev/vision-api",
		"localhost:5000/vision:1.0.0":          "localhost:5000 vision",
		"nginx":                                "registry-1.docker.io library/nginx",
		"dhqdev/vision-api":                    "registry-1.docker.io dhqdev/vision-api",
	} {
		h, r, err := splitImage(in)
		if err != nil || h+" "+r != want {
			t.Fatalf("%s: %s %s %v", in, h, r, err)
		}
	}
	a, _ := parse("1.10.0")
	b, _ := parse("v1.9.9")
	if !newer(a, b) || newer(b, a) {
		t.Fatal("compare")
	}
	if _, ok := parse("0.7.0-dev+abc"); ok {
		t.Fatal("dev version should not parse")
	}
}
