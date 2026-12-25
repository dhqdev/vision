package streaming

import (
	"bytes"
	"encoding/binary"
	"errors"
	"io"
	"log/slog"
	"math"
	"math/rand"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// realKeyframes asks ffprobe, which reads the whole file.
func realKeyframes(t *testing.T, file string) []float64 {
	t.Helper()
	out, err := exec.Command("ffprobe", "-v", "error", "-select_streams", "v:0", "-skip_frame", "nokey",
		"-show_entries", "frame=best_effort_timestamp_time", "-of", "csv=p=0", file).Output()
	if err != nil {
		t.Fatal(err)
	}
	var times []float64
	for _, l := range strings.Fields(string(out)) {
		v, err := strconv.ParseFloat(strings.Trim(l, ","), 64)
		if err != nil {
			t.Fatal(err)
		}
		times = append(times, v)
	}
	return times
}

func TestKeyframesMatchFFprobe(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	dir := t.TempDir()
	base := filepath.Join(dir, "base.mkv")
	// Irregular keyframes, B-frames and audio first.
	if out, err := exec.Command("ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=d=40", "-f", "lavfi", "-i", "testsrc=s=160x90:r=24000/1001:d=40",
		"-map", "0", "-map", "1", "-c:v", "libx264", "-preset", "ultrafast", "-bf", "2", "-g", "240", "-force_key_frames", "3.3,9,9.4,17.25,31", "-c:a", "aac", base).CombinedOutput(); err != nil {
		t.Skipf("ffmpeg: %v %s", err, out)
	}
	for name, args := range map[string][]string{
		"end.mp4":    {},
		"start.mp4":  {"-movflags", "+faststart"},
		"noedit.mp4": {"-use_editlist", "0"},
		"cues.mkv":   {},
		"front.mkv":  {"-reserve_index_space", "20000"},
	} {
		file := filepath.Join(dir, name)
		if out, err := exec.Command("ffmpeg", append(append([]string{"-v", "error", "-y", "-i", base, "-map", "0", "-c", "copy"}, args...), file)...).CombinedOutput(); err != nil {
			t.Fatalf("%s: %v %s", name, err, out)
		}
		f, err := os.Open(file)
		if err != nil {
			t.Fatal(err)
		}
		x, err := readIndex(f)
		_ = f.Close()
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		got := x.times
		want := realKeyframes(t, file)
		if len(got) != len(want) || len(want) < 5 {
			t.Fatalf("%s: got %v, want %v", name, got, want)
		}
		for i := range want {
			if math.Abs(got[i]-want[i]) > 0.05 {
				t.Fatalf("%s: keyframe %d at %.3f, want %.3f (%v / %v)", name, i, got[i], want[i], got, want)
			}
		}
		// A cut or damaged file never breaks the server.
		raw, _ := os.ReadFile(file)
		rnd := rand.New(rand.NewSource(1))
		for range 300 {
			b := bytes.Clone(raw[:1+rnd.Intn(len(raw))])
			for range 20 {
				b[rnd.Intn(len(b))] = byte(rnd.Intn(256))
			}
			_, _ = readIndex(bytes.NewReader(b))
		}
	}
}

// counted counts the bytes the source got to send.
type counted struct {
	http.ResponseWriter
	n *atomic.Int64
}

func (c counted) Write(b []byte) (int, error) {
	n, err := c.ResponseWriter.Write(b)
	c.n.Add(int64(n))
	return n, err
}

// The index read over HTTP is the same as from the disk, whatever the order of
// the blocks, and big tables in the middle do not cost a request each.
func TestKeyframesOverHTTP(t *testing.T) {
	file := make([]byte, 9*indexBlock+1234)
	rand.New(rand.NewSource(2)).Read(file)
	var requests atomic.Int32
	cut := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		if cut { // the source drops the connection halfway
			w.Header().Set("Content-Range", "bytes 0-99/100")
			w.Header().Set("Content-Length", "100")
			w.WriteHeader(http.StatusPartialContent)
			_, _ = w.Write(file[:40])
			return
		}
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(file))
	}))
	defer srv.Close()
	open := func() *httpRanges {
		requests.Store(0)
		return &httpRanges{ctx: t.Context(), url: srv.URL, blocks: map[int64][]byte{}}
	}
	check := func(h *httpRanges, off, size int, wantRequests int32) {
		t.Helper()
		b := make([]byte, size)
		if n, err := h.ReadAt(b, int64(off)); err != nil || !bytes.Equal(b, file[off:off+size]) {
			t.Fatalf("%d bytes at %d: %d, %v", size, off, n, err)
		}
		if n := requests.Load(); n != wantRequests {
			t.Fatalf("%d bytes at %d: %d requests, want %d", size, off, n, wantRequests)
		}
	}
	h := open()
	check(h, 10, 100, 1)
	check(h, indexBlock-5, 2*indexBlock, 1) // the next blocks: the same answer
	check(h, 5*indexBlock+7, 9, 1)          // a small jump too
	check(h, 0, 6*indexBlock, 1)            // all of it is already here
	check(h, 8*indexBlock, indexBlock+1234, 1)
	if n, err := h.ReadAt(make([]byte, 10), int64(len(file)-4)); n != 4 || !errors.Is(err, io.EOF) {
		t.Fatalf("at the end: %d, %v", n, err)
	}
	for _, off := range []int64{int64(len(file)), 50 * indexBlock, -indexBlock} {
		if n, err := h.ReadAt(make([]byte, 10), off); n != 0 || !errors.Is(err, io.EOF) {
			t.Fatalf("outside the file (%d): %d, %v", off, n, err)
		}
	}
	h.close()
	h = open()
	check(h, 0, 10, 1)
	check(h, 7*indexBlock, 10, 2) // a big jump asks again
	check(h, 2*indexBlock, 10, 3) // and going back
	h.close()
	cut = true // not the end of the file: it may work next time
	if _, err := open().ReadAt(make([]byte, 60), 0); err == nil || errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) || errors.Is(err, errNoIndex) {
		t.Fatalf("a cut answer: %v", err)
	}
}

func TestKeyframesEndpointReadsOnlyTheIndex(t *testing.T) {
	var requests atomic.Int32
	var sent atomic.Int64
	ranges := true
	// A hand-made MP4: 100 MB of video, then the index.
	box := func(typ string, body ...byte) []byte {
		n := len(body) + 8
		return append([]byte{byte(n >> 24), byte(n >> 16), byte(n >> 8), byte(n), typ[0], typ[1], typ[2], typ[3]}, body...)
	}
	join := func(b ...[]byte) []byte { return bytes.Join(b, nil) }
	u32 := func(v ...uint32) (b []byte) {
		for _, x := range v {
			b = append(b, byte(x>>24), byte(x>>16), byte(x>>8), byte(x))
		}
		return b
	}
	stbl := box("stbl", join(box("stts", u32(0, 1, 1000, 100)...), box("stss", u32(0, 4, 1, 11, 101, 501)...))...)
	trak := box("trak", box("mdia", join(box("mdhd", u32(0, 0, 0, 1000, 100000)...), box("hdlr", join(u32(0, 0), []byte("vide"))...), box("minf", stbl...))...)...)
	head := join(box("ftyp", []byte("isomxxxx")...), u32(100<<20), []byte("mdat"))
	file := make([]byte, len(head)-8+100<<20)
	copy(file, head)
	file = append(file, box("moov", trak...)...)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		if !ranges {
			r.Header.Del("Range")
		}
		http.ServeContent(counted{w, &sent}, r, "", time.Time{}, bytes.NewReader(file))
	}))
	defer srv.Close()
	tr := NewTranscoder("ffmpeg", "ffprobe", srv.URL, false, 1, slog.Default())
	if tr == nil {
		t.Skip("ffmpeg not installed")
	}
	got, _, err := tr.Keyframes(t.Context(), "/api/stream/proxy?u=a&exp=1&sig=x")
	if err != nil {
		t.Fatal(err)
	}
	// 0, 1, 10 and 50 s: the one at 1 s is too close to the first.
	if len(got) != 3 || got[0] != 0 || got[1] != 10 || got[2] != 50 {
		t.Fatalf("keyframes = %v", got)
	}
	n := requests.Load()
	if n > 2 { // the start of the file and the index
		t.Fatalf("%d requests to read the index", n)
	}
	if s := sent.Load(); s > 20<<20 {
		t.Fatalf("%d MB sent to read a small index", s>>20)
	}
	if _, _, err := tr.Keyframes(t.Context(), "/api/stream/proxy?u=a&exp=2&sig=y"); err != nil || requests.Load() != n {
		t.Fatalf("not cached: %v, %d requests", err, requests.Load())
	}
	// Without ranges there is no index to read, and no whole film to download.
	ranges = false
	if got, pictures, err := tr.Keyframes(t.Context(), "/api/stream/proxy?u=b"); err != nil || len(got) != 0 || pictures {
		t.Fatalf("no ranges: %v %v", got, err)
	}
	if _, _, err := tr.Keyframes(t.Context(), "http://elsewhere/x"); !errors.Is(err, errBadSource) {
		t.Fatalf("outside source: %v", err)
	}
}

// A film whose sound is converted starts exactly at the keyframe asked for (or
// at the one before the point), with its sound from the first moment.
func TestConvertedFilmStartsAtKeyframe(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	for _, name := range []string{"film.mkv", "film.mp4"} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			dir := t.TempDir()
			srv := httptest.NewServer(http.FileServer(http.Dir(dir)))
			defer srv.Close()
			if err := os.MkdirAll(filepath.Join(dir, "api", "stream"), 0o700); err != nil {
				t.Fatal(err)
			}
			brightFilm(t, filepath.Join(dir, "api", "stream"), name, "-c:v", "libx264", "-preset", "ultrafast", "-bf", "2", "-pix_fmt", "yuv420p")
			tr := NewTranscoder("ffmpeg", "ffprobe", srv.URL, false, 1, slog.Default())
			times, pictures, err := tr.Keyframes(t.Context(), "/api/stream/"+name)
			if err != nil || !pictures || len(times) != 6 { // 0, 3, 9, 17, 27, 31
				t.Fatalf("%v, %v, %v", times, pictures, err)
			}
			for start, from := range map[float64]float64{times[3]: 17, times[2]: 9, 15: 9, 30.5: 27} {
				rec := httptest.NewRecorder()
				tr.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), "GET", "/?audio=0&t="+strconv.FormatFloat(start, 'f', 3, 64)+"&src=/api/stream/"+name, nil))
				if rec.Code != http.StatusOK || rec.Header().Get("X-Vision-Transcode") != "remux" {
					t.Fatalf("%d %s", rec.Code, rec.Header())
				}
				out := filepath.Join(dir, "out.mp4")
				if err := os.WriteFile(out, rec.Body.Bytes(), 0o600); err != nil {
					t.Fatal(err)
				}
				b, err := exec.Command("ffmpeg", "-v", "error", "-i", out, "-frames:v", "1", "-pix_fmt", "yuvj420p", "-c:v", "mjpeg", "-f", "image2pipe", "-").Output()
				if err != nil {
					t.Fatal(err)
				}
				if got, _, _ := second(t, b); math.Abs(got-from) > 0.6 {
					t.Errorf("from %v: starts at %.1f s, want %v", start, got, from)
				}
				sound, err := exec.Command("ffmpeg", "-v", "error", "-i", out, "-t", "0.6", "-vn", "-af", "aresample=async=1:first_pts=0", "-ac", "1", "-f", "s16le", "-").Output()
				if err != nil {
					t.Fatal(err)
				}
				silent := 0
				for i := 0; i+1 < len(sound); i += 2 {
					if v := int16(binary.LittleEndian.Uint16(sound[i:])); v > -20 && v < 20 {
						silent++
					}
				}
				if len(sound) == 0 || silent > len(sound)/2/4 {
					t.Errorf("from %v: %d of %d samples are silent", start, silent, len(sound)/2)
				}
			}
		})
	}
}
