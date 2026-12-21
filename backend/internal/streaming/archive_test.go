package streaming

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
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
	a, err := tr.PrepareArchive(context.Background(), src, dir, ArchiveOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if len(a.Parts) != 1 || a.Joined != nil {
		t.Fatalf("parts = %+v", a.Parts)
	}
	p := a.Parts[0]
	if a.Width != 320 || a.Height != 240 || a.Duration < 9 || p.Duration < 9 || len(p.Thumb) == 0 || !bytes.HasPrefix(p.Thumb, []byte{0xff, 0xd8}) {
		t.Fatalf("archive = %+v (thumb %d bytes)", a, len(p.Thumb))
	}
	b, err := os.ReadFile(p.Path)
	if err != nil {
		t.Fatal(err)
	}
	// +faststart: the index (moov) comes before the media (mdat).
	if m, d := bytes.Index(b, []byte("moov")), bytes.Index(b, []byte("mdat")); m < 0 || d < 0 || m > d {
		t.Fatalf("moov at %d, mdat at %d", m, d)
	}
	checkStreams(t, p.Path)
	// Nothing was cut: the file lasts as long as the source.
	if got := fileSeconds(t, p.Path); got < a.Duration-0.5 {
		t.Fatalf("archive lasts %.2f s, source %.2f s", got, a.Duration)
	}
}

// checkStreams: HEVC copied (tagged hvc1 for Apple) and AC-3 made AAC.
func checkStreams(t *testing.T, file string) {
	t.Helper()
	out, err := exec.Command("ffprobe", "-v", "error", "-print_format", "json", "-show_streams", file).Output()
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
		t.Fatalf("%s streams = %+v", file, p.Streams)
	}
}

func fileSeconds(t *testing.T, file string) float64 {
	t.Helper()
	d, err := exec.Command("ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file).Output()
	if err != nil {
		t.Fatal(err)
	}
	got, _ := strconv.ParseFloat(strings.TrimSpace(string(d)), 64)
	return got
}

// A video bigger than one message goes in parts cut by time: every part is a
// whole MP4 that plays alone (a video in the Telegram app, not a piece of a
// file) and the parts join back into the whole film.
func TestPrepareArchiveInParts(t *testing.T) {
	tr, src := newTestTranscoder(t)
	probe, err := tr.probe(context.Background(), src)
	if err != nil || probe.BitRate <= 0 {
		t.Fatalf("probe = %+v, %v", probe, err)
	}
	est := int64(probe.Duration * float64(probe.BitRate) / 8)
	dir := t.TempDir()
	a, err := tr.PrepareArchive(context.Background(), src, dir, ArchiveOptions{MaxPart: est / 2})
	if err != nil {
		t.Fatal(err)
	}
	if len(a.Parts) < 2 || a.Joined == nil {
		t.Fatalf("parts = %+v", a.Parts)
	}
	total := 0.0
	for i, p := range a.Parts {
		if p.Size > est/2 || p.Duration <= 0.2 || len(p.Thumb) == 0 {
			t.Fatalf("part %d = %+v (limit %d)", i, p, est/2)
		}
		checkStreams(t, p.Path)
		total += p.Duration
	}
	if total < a.Duration-0.5 || a.Joined.Duration < a.Duration-0.5 {
		t.Fatalf("parts last %.2f s (joined %.2f), source %.2f s", total, a.Joined.Duration, a.Duration)
	}
}

// A part that still came out too big is cut again; the new parts still join.
func TestFitParts(t *testing.T) {
	tr, src := newTestTranscoder(t)
	dir := t.TempDir()
	a, err := tr.PrepareArchive(context.Background(), src, dir, ArchiveOptions{})
	if err != nil {
		t.Fatal(err)
	}
	limit := a.Parts[0].Size / 3
	paths, err := tr.fitParts(context.Background(), dir, []string{a.Parts[0].Path}, limit)
	if err != nil {
		t.Fatal(err)
	}
	if len(paths) < 3 {
		t.Fatalf("paths = %v", paths)
	}
	l, err := joinFiles(paths)
	if err != nil {
		t.Fatal(err)
	}
	if l.Duration < a.Duration-0.5 {
		t.Fatalf("joined %.2f s, source %.2f s", l.Duration, a.Duration)
	}
}

// Video in a format that would need encoding again is refused unless allowed.
func TestPrepareArchiveRefusesHeavyConvert(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	dir := t.TempDir()
	mkv := filepath.Join(dir, "old.mkv")
	gen := exec.Command("ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=d=3:s=160x120:r=25",
		"-c:v", "mpeg4", "-y", mkv)
	if out, err := gen.CombinedOutput(); err != nil {
		t.Skipf("ffmpeg: %v %s", err, out)
	}
	tr := testTranscoderFor(t, mkv)
	_, err := tr.PrepareArchive(context.Background(), "/api/stream/test.mkv", t.TempDir(), ArchiveOptions{})
	if !errors.Is(err, ErrNeedsConvert) {
		t.Fatalf("err = %v", err)
	}
	a, err := tr.PrepareArchive(context.Background(), "/api/stream/test.mkv", t.TempDir(), ArchiveOptions{Convert: true})
	if err != nil || len(a.Parts) != 1 {
		t.Fatalf("convert: %+v, %v", a, err)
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
