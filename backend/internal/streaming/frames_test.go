package streaming

import (
	"bytes"
	"errors"
	"image/jpeg"
	"log/slog"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"sync/atomic"
	"testing"
	"time"
)

// second tells the time of a picture of brightFilm, by its brightness, and its
// size.
func second(t *testing.T, b []byte) (at float64, w, h int) {
	t.Helper()
	img, err := jpeg.Decode(bytes.NewReader(b))
	if err != nil {
		t.Fatal(err)
	}
	r := img.Bounds()
	var sum, n float64
	for y := r.Dy() / 4; y < r.Dy()*3/4; y += 4 {
		for x := r.Dx() / 4; x < r.Dx()*3/4; x += 4 {
			l, _, _, _ := img.At(x, y).RGBA()
			sum += float64(l >> 8)
			n++
		}
	}
	return sum / n * brightSeconds / 255, r.Dx(), r.Dy()
}

const brightSeconds = 40

// brightFilm gets brighter by the second: from black to white.
func brightFilm(t *testing.T, dir, name string, args ...string) string {
	t.Helper()
	file := filepath.Join(dir, name)
	full := append([]string{"-v", "error", "-y", "-f", "lavfi", "-i", "anoisesrc=d=40:a=0.3:c=pink", "-f", "lavfi", "-i", "color=white:s=320x134:r=24:d=40,format=yuv420p,fade=d=40",
		"-map", "0", "-map", "1", "-force_key_frames", "3,9,17,31", "-g", "240", "-c:a", "aac"}, args...)
	if out, err := exec.Command("ffmpeg", append(full, file)...).CombinedOutput(); err != nil {
		t.Skipf("ffmpeg: %v %s", err, out)
	}
	return file
}

// One picture of each keyframe, from all the ways a film may come, reading
// only what is needed.
func TestFrames(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	dir := t.TempDir()
	h264 := []string{"-c:v", "libx264", "-preset", "ultrafast", "-bf", "2", "-pix_fmt", "yuv420p"}
	hevc := []string{"-c:v", "libx265", "-preset", "ultrafast", "-x265-params", "log-level=none", "-pix_fmt", "yuv420p10le"}
	for name, args := range map[string][]string{
		"h264.mkv":  h264,
		"h264.mp4":  h264,
		"start.mp4": append([]string{"-movflags", "+faststart"}, h264...),
		"open.mkv":  append([]string{"-x264-params", "open-gop=1:keyint=240"}, h264...),
		"hevc.mkv":  hevc,
		"hevc.mp4":  append([]string{"-tag:v", "hvc1"}, hevc...),
		"vp9.webm":  {"-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-c:a", "libopus"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			file := brightFilm(t, dir, name, args...)
			var sent atomic.Int64
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				f, err := os.Open(file)
				if err != nil {
					t.Error(err)
					return
				}
				defer f.Close()
				http.ServeContent(counted{w, &sent}, r, "", time.Time{}, f)
			}))
			defer srv.Close()
			tr := NewTranscoder("ffmpeg", "ffprobe", srv.URL, false, 1, slog.Default())
			src := "/api/stream/proxy?u=" + name
			x, err := tr.videoIndex(t.Context(), src)
			if err != nil || len(x.frames) != len(x.times) || len(x.times) < 5 {
				t.Fatalf("index: %v, %d times, %d frames", err, len(x.times), len(x.frames))
			}
			look := func(at, from float64) {
				t.Helper()
				b, err := tr.Frame(t.Context(), src, at, false)
				if err != nil {
					t.Fatalf("at %v s: %v", at, err)
				}
				got, w, h := second(t, b)
				if w != frameWidth || h != frameHeight {
					t.Fatalf("%dx%d", w, h)
				}
				if math.Abs(got-from) > 0.6 {
					t.Errorf("at %v s: the picture of %.1f s, want the one of %v s", at, got, from)
				}
			}
			look(0, 0)
			look(3.4, 3)
			look(12.9, 9)
			look(13.2, 17)
			look(1000, 31)
			// Without the place inside the cluster (old files).
			if x.frames[0].size == 0 {
				for i := range x.frames {
					x.frames[i].rel = -1
				}
				tr.frames.Purge()
				look(9, 9)
				look(31, 31)
			}
		})
	}
}

func TestNoFrame(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(bytes.Repeat([]byte("0123456789abcdef"), 1000)))
	}))
	defer srv.Close()
	tr := NewTranscoder("ffmpeg", "ffprobe", srv.URL, false, 1, slog.Default())
	if _, err := tr.Frame(t.Context(), "/api/stream/proxy?u=a", 10, false); !errors.Is(err, ErrNoFrame) {
		t.Fatalf("a file without index: %v", err)
	}
	if _, err := tr.Frame(t.Context(), "http://elsewhere/x", 10, false); !errors.Is(err, errBadSource) {
		t.Fatalf("outside source: %v", err)
	}
}

// A torrent gives the pictures at hand without downloading anything for them.
func TestFrameNearInTorrent(t *testing.T) {
	e, ih, data := localTorrent(t, 24<<20, 1<<20, 12<<20)
	srv := e.testServer(t, ih)
	ask := func(from, to int, how string) int {
		req, _ := http.NewRequestWithContext(t.Context(), "GET", srv.URL+"?preview="+how, nil)
		req.Header.Set("Range", "bytes="+strconv.Itoa(from)+"-"+strconv.Itoa(to-1))
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		var b bytes.Buffer
		if _, err := b.ReadFrom(resp.Body); err != nil {
			t.Fatal(err)
		}
		if resp.StatusCode == http.StatusPartialContent && !bytes.Equal(b.Bytes(), data[from:to]) {
			t.Fatalf("%d-%d: other bytes", from, to)
		}
		return resp.StatusCode
	}
	if s := ask(10<<20+5, 10<<20+900, previewNear); s != http.StatusConflict {
		t.Fatalf("not in memory: %d", s)
	}
	if s := ask(10<<20, 11<<20, "1"); s != http.StatusPartialContent {
		t.Fatalf("downloading it: %d", s)
	}
	for range 100 { // checked against its hash a moment later
		if e.entries[ih].t.Piece(10).State().Complete {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if s := ask(10<<20+5, 10<<20+900, previewNear); s != http.StatusPartialContent {
		t.Fatalf("in memory now: %d", s)
	}
	if s := ask(10<<20+5, 12<<20+900, previewNear); s != http.StatusConflict {
		t.Fatalf("only a part in memory: %d", s)
	}
}

// A film in HDR keeps its brightness and does not come out grey.
func TestFrameOfHDR(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	dir := t.TempDir()
	srv := httptest.NewServer(http.FileServer(http.Dir(dir)))
	defer srv.Close()
	tr := NewTranscoder("ffmpeg", "ffprobe", srv.URL, false, 1, slog.Default())
	if err := os.MkdirAll(filepath.Join(dir, "api", "stream"), 0o700); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"hdr.mkv", "hdr.mp4"} {
		out, err := exec.Command("ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=320x180:r=24:d=5,format=yuv420p",
			"-vf", "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv,zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt2020:t=smpte2084:m=bt2020nc:r=tv:npl=203,format=yuv420p10le",
			"-c:v", "libx265", "-preset", "ultrafast", "-x265-params", "log-level=none:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc", filepath.Join(dir, "api", "stream", name)).CombinedOutput()
		if err != nil {
			t.Skipf("ffmpeg: %v %s", err, out)
		}
		b, err := tr.Frame(t.Context(), "/api/stream/"+name, 0, false)
		if err != nil {
			t.Fatal(err)
		}
		img, err := jpeg.Decode(bytes.NewReader(b))
		if err != nil {
			t.Fatal(err)
		}
		r, g, b2, _ := img.At(200, 120).RGBA()
		if r>>8 < 170 || g>>8 > 60 || b2>>8 > 60 {
			t.Errorf("%s: red came out as %d %d %d", name, r>>8, g>>8, b2>>8)
		}
	}
}
