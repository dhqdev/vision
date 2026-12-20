package streaming

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/stremio"
)

func TestPrepareArchive(t *testing.T) {
	tr, src := newTestTranscoder(t)
	dir := t.TempDir()
	a, err := tr.PrepareArchive(context.Background(), src, dir, 50<<20)
	if err != nil {
		t.Fatal(err)
	}
	if a.Width != 320 || a.Height != 240 || a.Duration < 9 || len(a.Thumb) == 0 || !bytes.HasPrefix(a.Thumb, []byte{0xff, 0xd8}) {
		t.Fatalf("archive = %+v (thumb %d bytes)", a, len(a.Thumb))
	}
	b, err := os.ReadFile(a.Path)
	if err != nil {
		t.Fatal(err)
	}
	// +faststart: the index (moov) comes before the media (mdat).
	if m, d := bytes.Index(b, []byte("moov")), bytes.Index(b, []byte("mdat")); m < 0 || d < 0 || m > d {
		t.Fatalf("moov at %d, mdat at %d", m, d)
	}
	out, err := exec.Command("ffprobe", "-v", "error", "-print_format", "json", "-show_streams", a.Path).Output()
	if err != nil {
		t.Fatal(err)
	}
	var p struct {
		Streams []struct {
			CodecName string `json:"codec_name"`
			Tag       string `json:"codec_tag_string"`
		} `json:"streams"`
	}
	_ = json.Unmarshal(out, &p)
	if len(p.Streams) != 2 || p.Streams[0].CodecName != "hevc" || p.Streams[0].Tag != "hvc1" || p.Streams[1].CodecName != "aac" {
		t.Fatalf("streams = %+v", p.Streams)
	}
	// Over the limit: refused.
	if _, err := tr.PrepareArchive(context.Background(), src, t.TempDir(), 10<<10); err != ErrTooBig {
		t.Fatalf("limit: %v", err)
	}
}

func TestDescribeTelegramArchive(t *testing.T) {
	s := NewSigner([]byte("test-secret-test-secret-test-secret!"), time.Hour)
	pb := s.Describe(stremio.Stream{URL: TelegramPrefix + "42"}, DescribeOptions{TranscodeEnabled: true})
	if pb.Kind != KindHTTP || !pb.WebReady || !strings.HasPrefix(pb.URL, "/api/stream/telegram/42?") || pb.HLSURL == "" {
		t.Fatalf("playback = %+v", pb)
	}
	u, _ := url.Parse(pb.URL)
	if err := s.Verify(u.Path, u.Query()); err != nil {
		t.Fatal(err)
	}
	if pb := s.Describe(stremio.Stream{URL: TelegramPrefix + "x"}, DescribeOptions{}); pb.Kind != KindUnsupported {
		t.Fatalf("bad id = %+v", pb)
	}
}

func TestPrepareArchiveCompressesToFit(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	// Noise barely compresses: the copy is far over the limit below.
	dir := t.TempDir()
	mkv := filepath.Join(dir, "big.mkv")
	gen := exec.Command("ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "nullsrc=s=640x360:r=25:d=6,geq=random(1)*255:128:128",
		"-f", "lavfi", "-i", "sine=d=6", "-c:v", "libx264", "-preset", "ultrafast", "-qp", "0", "-c:a", "ac3", "-shortest", "-y", mkv)
	if out, err := gen.CombinedOutput(); err != nil {
		t.Skipf("ffmpeg cannot make the test file: %v %s", err, out)
	}
	st, _ := os.Stat(mkv)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.ServeFile(w, r, mkv) }))
	t.Cleanup(srv.Close)
	tr := NewTranscoder("ffmpeg", "ffprobe", srv.URL, false, 2, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if tr == nil {
		t.Skip("ffprobe not installed")
	}
	t.Cleanup(tr.Close)
	limit := int64(1 << 20) // 1 MiB for 6 s: about 1.3 Mbps
	if st.Size() < 3*limit {
		t.Fatalf("test source too small: %d", st.Size())
	}
	a, err := tr.PrepareArchive(context.Background(), "/api/stream/big.mkv?exp=1&sig=a", t.TempDir(), limit)
	if err != nil {
		t.Fatal(err)
	}
	out, _ := os.Stat(a.Path)
	if out.Size() > limit || out.Size() < limit/3 {
		t.Fatalf("compressed to %d bytes for a limit of %d", out.Size(), limit)
	}
	t.Logf("compressed to %d of %d bytes (%.0f%%)", out.Size(), limit, 100*float64(out.Size())/float64(limit))
	// Nothing was cut: the file lasts as long as the source.
	d, err := exec.Command("ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", a.Path).Output()
	t.Logf("source %.2f s, archive %s s", a.Duration, strings.TrimSpace(string(d)))
	if got, _ := strconv.ParseFloat(strings.TrimSpace(string(d)), 64); err != nil || got < a.Duration-0.5 {
		t.Fatalf("archive lasts %s s, source %.2f s (%v)", d, a.Duration, err)
	}
	// 1.3 Mbps carries 720p at most: 640x360 stays as it is.
	if a.Width != 640 || a.Height != 360 || a.Duration < 5 {
		t.Fatalf("archive = %+v", a)
	}
}

func TestPlanCompression(t *testing.T) {
	gib2 := int64(2000 << 20)
	// A 2 h 4K film in 2000 MiB: about 2.1 Mbps of video, shown at 1080p.
	c, ok := planCompression(gib2, 7200, 3840, 2160, archiveFill)
	if !ok || c.width != 1920 || c.height != 1080 || !strings.Contains(strings.Join(c.args, " "), "scale=-2:1080") {
		t.Fatalf("4K plan = %+v %v", c, ok)
	}
	// A 1080p film that only needs a little less: keeps the size.
	c, ok = planCompression(gib2, 3600, 1920, 1080, archiveFill)
	if !ok || c.height != 1080 || strings.Contains(strings.Join(c.args, " "), "scale=") {
		t.Fatalf("1080p plan = %+v %v", c, ok)
	}
	// Not even a minimum bitrate fits: refused.
	if _, ok := planCompression(10<<10, 10, 320, 240, archiveFill); ok {
		t.Fatal("planned a video with no room")
	}
}
