package streaming

import (
	"bytes"
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync/atomic"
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
	// A seek replaces the session: the old one is gone, its memory freed.
	old := tr.hls.get(res.ID)
	res2, err := tr.StartHLS(ctx, src, 5, 0, AudioWish{}, res.ID)
	if err != nil {
		t.Fatal(err)
	}
	if get("index.m3u8", "").Code != http.StatusGone {
		t.Fatal("the replaced session still answers")
	}
	if old.file("seg_0.m4s") != nil || !old.ended {
		t.Fatal("the replaced session's files are still in memory")
	}
	tr.StopHLS(res2.ID)
	if tr.hls.get(res2.ID) != nil {
		t.Fatal("stopped session still listed")
	}
}

// A film bigger than the memory of a session: ffmpeg waits for the viewer,
// what was watched is let go and nothing is written to disk, even when the
// source drops the connection during the wait.
func TestHLSMemory(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	mkv := filepath.Join(t.TempDir(), "film.mkv")
	if out, err := exec.Command("ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=d=120:s=640x360:r=24",
		"-f", "lavfi", "-i", "sine=d=120", "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "3M", "-minrate", "3M", "-maxrate", "3M", "-bufsize", "3M",
		"-g", "48", "-c:a", "ac3", "-y", mkv).CombinedOutput(); err != nil {
		t.Fatalf("%v %s", err, out)
	}
	defer func(n int64) { hlsMemory = n }(hlsMemory)
	hlsMemory = 28 << 20 // 11 MB ahead, 17 MB behind; the film has some 45 MB
	work := t.TempDir()
	t.Chdir(work)
	t.Setenv("TMPDIR", work)

	var gets, cut atomic.Int64
	src := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if gets.Add(1); r.Header.Get("User-Agent") != "" && cut.Load() == 1 {
			cut.Store(2)
		}
		http.ServeFile(&cutWriter{w, &cut}, r, mkv)
	}))
	defer src.Close()
	tr := NewTranscoder("ffmpeg", "ffprobe", src.URL, false, 2, slog.New(slog.NewTextHandler(io.Discard, nil)))
	tr.readRate = false // as fast as it goes: only the memory holds it back
	defer tr.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Second)
	defer cancel()
	res, err := tr.StartHLS(ctx, "/api/stream/test.mkv", 0, 0, AudioWish{}, "")
	if err != nil {
		t.Fatal(err)
	}
	s := tr.hls.get(res.ID)
	state := func() (made, first int, held int64, paused bool) {
		s.mu.Lock()
		defer s.mu.Unlock()
		for _, f := range s.files {
			held += f.size
		}
		return s.made, s.first, held, s.paused
	}
	get := func(name string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		tr.ServeHLSFile(w, httptest.NewRequest("GET", "/", nil), res.ID, name)
		return w
	}
	// Nobody reads on: ffmpeg stops ahead of the viewer and stays there.
	for {
		if _, _, _, paused := state(); paused || ctx.Err() != nil {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	time.Sleep(time.Second)
	made, _, held, paused := state()
	if !paused || made < 3 || made > 12 || held > hlsMemory {
		t.Fatalf("waiting: made %d, %d MB, paused %v", made, held>>20, paused)
	}
	cut.Store(1) // the source closes the connection now
	var video bytes.Buffer
	video.Write(get("init.mp4").Body.Bytes())
	var peak int64
	for n := 0; ; n++ {
		pl := get("index.m3u8").Body.String()
		for !strings.Contains(pl, segName(n)) && !strings.Contains(pl, "#EXT-X-ENDLIST") && ctx.Err() == nil {
			time.Sleep(time.Millisecond) // sees the playlist as soon as it changes
			pl = get("index.m3u8").Body.String()
		}
		if !strings.Contains(pl, segName(n)) {
			break
		}
		w := get(segName(n)) // listed: it has to be there
		if w.Code != 200 {
			t.Fatalf("%s is in the playlist but answers %d", segName(n), w.Code)
		}
		video.Write(w.Body.Bytes())
		_, _, held, _ := state()
		peak = max(peak, held)
	}
	if ctx.Err() != nil {
		t.Fatal("the film stopped in the middle")
	}
	if cut.Load() != 2 {
		t.Fatalf("the source was not cut (%d requests)", gets.Load())
	}
	// The whole film arrived, and it is the same picture.
	joined := filepath.Join(t.TempDir(), "joined.mp4")
	_ = os.WriteFile(joined, video.Bytes(), 0o600)
	if a, b := frameHash(t, mkv), frameHash(t, joined); a != b || a == "" {
		t.Fatalf("the film differs from the source: %q, %q", a, b)
	}
	_, first, held, _ := state()
	pl := get("index.m3u8").Body.String()
	m := regexp.MustCompile(`#VISION-FROM:([0-9.]+)`).FindStringSubmatch(pl)
	if first == 0 || m == nil || m[1] == "0.000" || get(segName(0)).Code != http.StatusNotFound {
		t.Fatalf("what was watched is still there: first %d, %v", first, m)
	}
	if peak > hlsMemory+3<<20 {
		t.Fatalf("memory peaked at %d MB of %d (now %d)", peak>>20, hlsMemory>>20, held>>20)
	}
	if left, _ := os.ReadDir(work); len(left) != 0 {
		t.Fatalf("written to disk: %v", left)
	}
}

// cutWriter closes the connection when cut is 1.
type cutWriter struct {
	http.ResponseWriter
	cut *atomic.Int64
}

func (c *cutWriter) Write(b []byte) (int, error) {
	if c.cut.Load() == 1 {
		panic(http.ErrAbortHandler)
	}
	return c.ResponseWriter.Write(b)
}

// frameHash is the hash of every video frame of a file, decoded.
func frameHash(t *testing.T, file string) string {
	t.Helper()
	out, err := exec.Command("ffmpeg", "-hide_banner", "-loglevel", "error", "-i", file, "-map", "0:v:0", "-fps_mode", "passthrough", "-f", "md5", "-").CombinedOutput()
	if err != nil {
		t.Fatalf("%v %s", err, out)
	}
	return strings.TrimSpace(string(out))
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
