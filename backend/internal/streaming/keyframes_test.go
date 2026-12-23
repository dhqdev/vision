package streaming

import (
	"bytes"
	"errors"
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
		got, err := readKeyframes(f)
		_ = f.Close()
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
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
			_, _ = readKeyframes(bytes.NewReader(b))
		}
	}
}

func TestKeyframesEndpointReadsOnlyTheIndex(t *testing.T) {
	var requests atomic.Int32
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
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(file))
	}))
	defer srv.Close()
	tr := NewTranscoder("ffmpeg", "ffprobe", srv.URL, false, 1, slog.Default())
	if tr == nil {
		t.Skip("ffmpeg not installed")
	}
	got, err := tr.Keyframes(t.Context(), "/api/stream/proxy?u=a&exp=1&sig=x")
	if err != nil {
		t.Fatal(err)
	}
	// 0, 1, 10 and 50 s: the one at 1 s is too close to the first.
	if len(got) != 3 || got[0] != 0 || got[1] != 10 || got[2] != 50 {
		t.Fatalf("keyframes = %v", got)
	}
	n := requests.Load()
	if n > 3 {
		t.Fatalf("%d requests to read the index", n)
	}
	if _, err := tr.Keyframes(t.Context(), "/api/stream/proxy?u=a&exp=2&sig=y"); err != nil || requests.Load() != n {
		t.Fatalf("not cached: %v, %d requests", err, requests.Load())
	}
	// Without ranges there is no index to read, and no whole film to download.
	ranges = false
	if got, err := tr.Keyframes(t.Context(), "/api/stream/proxy?u=b"); err != nil || len(got) != 0 {
		t.Fatalf("no ranges: %v %v", got, err)
	}
	if _, err := tr.Keyframes(t.Context(), "http://elsewhere/x"); !errors.Is(err, errBadSource) {
		t.Fatalf("outside source: %v", err)
	}
}
