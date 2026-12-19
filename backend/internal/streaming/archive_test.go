package streaming

import (
	"bytes"
	"context"
	"encoding/json"
	"net/url"
	"os"
	"os/exec"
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
