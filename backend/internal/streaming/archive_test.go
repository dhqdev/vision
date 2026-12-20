package streaming

import (
	"bytes"
	"context"
	"encoding/json"
	"net/url"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/stremio"
)

func TestPrepareArchive(t *testing.T) {
	tr, src := newTestTranscoder(t)
	dir := t.TempDir()
	a, err := tr.PrepareArchive(context.Background(), src, dir)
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
	// Nothing was cut: the file lasts as long as the source.
	d, err := exec.Command("ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", a.Path).Output()
	if got, _ := strconv.ParseFloat(strings.TrimSpace(string(d)), 64); err != nil || got < a.Duration-0.5 {
		t.Fatalf("archive lasts %s s, source %.2f s (%v)", d, a.Duration, err)
	}
}

func TestLowPriority(t *testing.T) {
	if _, err := exec.LookPath("nice"); err != nil {
		t.Skip("nice not installed")
	}
	out, err := lowPriority(context.Background(), "sh", "-c", "cut -d' ' -f19 /proc/self/stat").Output()
	if err != nil {
		t.Skip("no /proc here")
	}
	if strings.TrimSpace(string(out)) != "19" {
		t.Fatalf("nice = %q, want 19", out)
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
