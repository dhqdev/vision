package streaming

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// newTestTranscoder serves an HEVC/AC-3 MKV (made by ffmpeg) at
// /api/stream/test.mkv and returns a transcoder reading from it.
func newTestTranscoder(t *testing.T) (*Transcoder, string) {
	t.Helper()
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	dir := t.TempDir()
	mkv := filepath.Join(dir, "test.mkv")
	gen := exec.Command("ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=d=10:s=320x240:r=25",
		"-f", "lavfi", "-i", "sine=d=10", "-c:v", "libx265", "-x265-params", "log-level=none:keyint=25", "-c:a", "ac3", "-shortest", "-y", mkv)
	if out, err := gen.CombinedOutput(); err != nil {
		t.Skipf("ffmpeg cannot make an HEVC test file: %v %s", err, out)
	}
	return testTranscoderFor(t, mkv), "/api/stream/test.mkv?exp=1&sig=a"
}

// testTranscoderFor serves file at /api/stream/test.mkv to a transcoder.
func testTranscoderFor(t *testing.T, file string) *Transcoder {
	t.Helper()
	src := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeFile(w, r, file)
	}))
	t.Cleanup(src.Close)
	tr := NewTranscoder("ffmpeg", "ffprobe", src.URL, false, 2, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if tr == nil {
		t.Skip("ffprobe not installed")
	}
	t.Cleanup(tr.Close)
	return tr
}

func TestProbeCache(t *testing.T) {
	tr, src := newTestTranscoder(t)
	a, err := tr.Probe(context.Background(), src)
	if err != nil {
		t.Fatal(err)
	}
	if a.VideoCodec != "hevc" || a.BrowserPlayable || !a.VideoCopy {
		t.Fatalf("probe = %+v", a)
	}
	// Signed again (another exp/sig): same file, same cached result.
	b, err := tr.Probe(context.Background(), "/api/stream/test.mkv?exp=2&sig=b")
	if err != nil || b != a {
		t.Fatalf("expected the cached probe, got %p vs %p (%v)", b, a, err)
	}
}

func TestHLSSession(t *testing.T) {
	tr, src := newTestTranscoder(t)
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	res, err := tr.StartHLS(ctx, src, 0, 0, AudioWish{}, "")
	if err != nil {
		t.Fatal(err)
	}
	if res.Mode != "remux" || res.Duration < 9 || !strings.HasSuffix(res.Playlist, "/index.m3u8") {
		t.Fatalf("start = %+v", res)
	}
	get := func(name, rng string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", "/api/stream/hls/"+res.ID+"/"+name, nil)
		if rng != "" {
			r.Header.Set("Range", rng)
		}
		w := httptest.NewRecorder()
		tr.ServeHLSFile(w, r, res.ID, name)
		return w
	}
	pl := get("index.m3u8", "")
	if pl.Code != 200 || !strings.Contains(pl.Body.String(), "#EXT-X-START:TIME-OFFSET=0") || !strings.Contains(pl.Body.String(), "seg_0.m4s") {
		t.Fatalf("playlist %d:\n%s", pl.Code, pl.Body.String())
	}
	if ct := pl.Header().Get("Content-Type"); ct != "application/vnd.apple.mpegurl" {
		t.Fatalf("playlist content type %q", ct)
	}
	initSeg := get("init.mp4", "")
	if initSeg.Code != 200 || !strings.Contains(initSeg.Body.String(), "hvc1") {
		t.Fatalf("init.mp4 %d: missing the hvc1 tag Safari needs", initSeg.Code)
	}
	if r := get("seg_0.m4s", "bytes=0-99"); r.Code != http.StatusPartialContent || r.Body.Len() != 100 {
		t.Fatalf("segment range: %d, %d bytes", r.Code, r.Body.Len())
	}
	if r := get("../../etc/passwd", ""); r.Code != 404 {
		t.Fatalf("path traversal answered %d", r.Code)
	}
	// A seek replaces the session: the old one is gone, files included.
	dir := tr.hls.get(res.ID).dir
	res2, err := tr.StartHLS(ctx, src, 5, 0, AudioWish{}, res.ID)
	if err != nil {
		t.Fatal(err)
	}
	if get("index.m3u8", "").Code != http.StatusGone {
		t.Fatal("the replaced session still answers")
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatal("the replaced session's files are still on disk")
	}
	tr.StopHLS(res2.ID)
	if tr.hls.get(res2.ID) != nil {
		t.Fatal("stopped session still listed")
	}
}

func TestSupportsReadRate(t *testing.T) {
	for v, want := range map[string]bool{
		"ffmpeg version 6.1.2 ": true, "ffmpeg version 6.0 ": false, "ffmpeg version n7.1": true,
		"ffmpeg version 5.1.4-0+deb12u1": false, "ffmpeg version N-112345-gabc": false,
	} {
		if got := supportsReadRate(v); got != want {
			t.Errorf("%q = %v", v, got)
		}
	}
}
