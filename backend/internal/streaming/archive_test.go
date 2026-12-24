package streaming

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/mp4join"
	"github.com/dhqdev/vision/backend/internal/ramfile"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

// madePart is a part of an archive read to a file, as the channel gets it.
type madePart struct {
	path     string
	size     int64
	duration float64
	thumb    []byte
}

// readArchive reads every part while it is made, as the upload does.
func readArchive(t *testing.T, a *Archive) ([]madePart, *mp4join.Layout, error) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Second)
	defer cancel()
	dir := t.TempDir()
	var out []madePart
	for {
		p, err := a.Next(ctx)
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, nil, err
		}
		m := madePart{path: filepath.Join(dir, fmt.Sprintf("parte_%03d.mp4", len(out)))}
		f, err := os.Create(m.path)
		if err != nil {
			t.Fatal(err)
		}
		m.size, err = p.File.Chunks(ctx, 2, func(_ context.Context, i int, b []byte, _ int) error {
			_, err := f.WriteAt(b, int64(i)*ramfile.Chunk)
			return err
		})
		f.Close()
		if err != nil {
			return nil, nil, err
		}
		if m.duration, err = p.Duration(); err != nil {
			t.Fatal(err)
		}
		m.thumb = p.Thumb(ctx)
		out = append(out, m)
	}
	l, err := a.Finish(ctx)
	return out, l, err
}

func openArchive(t *testing.T, tr *Transcoder, src string, o ArchiveOptions) *Archive {
	t.Helper()
	a, err := tr.OpenArchive(context.Background(), src, o)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(a.Close)
	return a
}

func TestArchive(t *testing.T) {
	tr, src := newTestTranscoder(t)
	a := openArchive(t, tr, src, ArchiveOptions{})
	parts, joined, err := readArchive(t, a)
	if err != nil {
		t.Fatal(err)
	}
	if len(parts) != 1 || joined != nil {
		t.Fatalf("parts = %+v", parts)
	}
	p := parts[0]
	if a.Width != 320 || a.Height != 240 || a.Duration < 9 || p.duration < 9 || !bytes.HasPrefix(p.thumb, []byte{0xff, 0xd8}) {
		t.Fatalf("archive %dx%d, %.1f s; part %.1f s, thumb %d bytes", a.Width, a.Height, a.Duration, p.duration, len(p.thumb))
	}
	b, err := os.ReadFile(p.path)
	if err != nil {
		t.Fatal(err)
	}
	// The index (moov) comes before the media (mdat).
	if m, d := bytes.Index(b, []byte("moov")), bytes.Index(b, []byte("mdat")); m < 0 || d < 0 || m > d {
		t.Fatalf("moov at %d, mdat at %d", m, d)
	}
	checkStreams(t, p.path)
	// Nothing was cut: the file lasts as long as the source.
	if got := fileSeconds(t, p.path); got < a.Duration-0.5 || math.Abs(got-p.duration) > 0.1 {
		t.Fatalf("archive lasts %.2f s (%.2f read here), source %.2f s", got, p.duration, a.Duration)
	}
}

// A film much bigger than what may wait in memory, sent slower than it is
// made: the memory stays bounded, nothing goes to disk and the picture is the
// same, frame by frame, in one MP4 and in parts.
func TestArchiveMemory(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	mkv := filepath.Join(t.TempDir(), "film.mkv")
	if out, err := exec.Command("ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=d=60:s=640x360:r=24",
		"-f", "lavfi", "-i", "sine=d=60", "-c:v", "libx264", "-preset", "veryfast", "-b:v", "6M", "-minrate", "6M", "-maxrate", "6M", "-bufsize", "6M", "-x264-params", "nal-hrd=cbr",
		"-bf", "2", "-g", "48", "-c:a", "ac3", "-y", mkv).CombinedOutput(); err != nil {
		t.Fatalf("%v %s", err, out)
	}
	st, _ := os.Stat(mkv)
	defer func(n int64) { archiveAhead = n }(archiveAhead)
	archiveAhead = 6 << 20
	tr := testTranscoderFor(t, mkv)
	want := frames(t, mkv)
	work := t.TempDir()
	t.Chdir(work)
	t.Setenv("TMPDIR", work)
	for _, maxPart := range []int64{0, st.Size() / 3} {
		out := t.TempDir()
		a := openArchive(t, tr, "/api/stream/test.mkv", ArchiveOptions{MaxPart: maxPart})
		var files []*os.File
		var made []mp4join.Part
		var peak int64
		var mu sync.Mutex
		for {
			p, err := a.Next(t.Context())
			if errors.Is(err, io.EOF) {
				break
			}
			if err != nil {
				t.Fatal(err)
			}
			f, _ := os.Create(filepath.Join(out, fmt.Sprint(len(files))))
			defer f.Close()
			size, err := p.File.Chunks(t.Context(), 2, func(_ context.Context, i int, b []byte, _ int) error {
				time.Sleep(20 * time.Millisecond) // some 50 MB/s
				var held int64
				for _, q := range a.parts {
					held += q.File.Held()
				}
				mu.Lock()
				peak = max(peak, held)
				mu.Unlock()
				_, err := f.WriteAt(b, int64(i)*ramfile.Chunk)
				return err
			})
			if err != nil {
				t.Fatal(err)
			}
			if maxPart > 0 && size > maxPart {
				t.Fatalf("part of %d bytes, the limit is %d", size, maxPart)
			}
			files = append(files, f)
			made = append(made, mp4join.Part{R: f, Size: size})
		}
		joined, err := a.Finish(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		// The rooms for the indexes, the wait and what fits in 25 ms of ffmpeg.
		if limit := int64(len(a.parts)+1)<<20 + archiveAhead + 16<<20; peak > limit || st.Size() < 2*archiveAhead {
			t.Errorf("limit %d: memory peaked at %d MB of %d (film of %d MB)", maxPart, peak>>20, limit>>20, st.Size()>>20)
		}
		var got []string
		for _, f := range files {
			got = append(got, frames(t, f.Name())...)
		}
		if !slices.Equal(got, want) {
			t.Fatalf("limit %d: %d frames, %d in the source, or not the same", maxPart, len(got), len(want))
		}
		if maxPart > 0 {
			if len(files) != a.Count || len(files) < 3 {
				t.Fatalf("%d parts, %d planned", len(files), a.Count)
			}
			whole := filepath.Join(out, "whole.mp4")
			w, _ := os.Create(whole)
			if err := joined.ReadAt(0, joined.Size, w, func(i int, off, n int64, w io.Writer) error {
				_, err := io.Copy(w, io.NewSectionReader(made[i].R, off, n))
				return err
			}); err != nil {
				t.Fatal(err)
			}
			w.Close()
			// Joined, the last two frames may stay out (the start delay of
			// B-frames), never one in the middle.
			if got := frames(t, whole); len(got) < len(want)-2 || !slices.Equal(got, want[:len(got)]) {
				t.Fatalf("joined: %d frames, %d in the source, or not the same", len(got), len(want))
			}
		}
		a.Close()
	}
	if left, _ := os.ReadDir(work); len(left) != 0 {
		t.Fatalf("written to disk: %v", left)
	}
}

// frames is the hash of each video frame of a file, decoded.
func frames(t *testing.T, file string) []string {
	t.Helper()
	out, err := exec.Command("ffmpeg", "-hide_banner", "-loglevel", "error", "-i", file, "-map", "0:v:0", "-fps_mode", "passthrough", "-f", "framemd5", "-").Output()
	if err != nil {
		t.Fatal(err)
	}
	var list []string
	for line := range strings.Lines(string(out)) {
		if f := strings.Fields(line); len(f) > 0 && f[0] != "" && line[0] != '#' {
			list = append(list, f[len(f)-1])
		}
	}
	return list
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
func TestArchiveInParts(t *testing.T) {
	tr, src := newTestTranscoder(t)
	// 5 s parts: well below what the room for the index alone takes would be
	// refused, so the plan is made by hand.
	a, err := tr.OpenArchive(context.Background(), src, ArchiveOptions{Try: 2}) // 1 part, then 2, then 3
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	parts, joined, err := readArchive(t, a)
	if err != nil {
		t.Fatal(err)
	}
	if len(parts) != 3 || a.Count != 3 || joined == nil {
		t.Fatalf("parts = %+v", parts)
	}
	total := 0.0
	for i, p := range parts {
		if p.duration <= 0.2 || len(p.thumb) == 0 {
			t.Fatalf("part %d lasts %.2f s, thumb %d bytes", i, p.duration, len(p.thumb))
		}
		checkStreams(t, p.path)
		total += p.duration
	}
	if total < a.Duration-0.5 || joined.Duration < a.Duration-0.5 {
		t.Fatalf("parts last %.2f s (joined %.2f), source %.2f s", total, joined.Duration, a.Duration)
	}
}

// A part that passes the limit stops everything with an error that asks for
// more parts.
func TestArchivePartTooBig(t *testing.T) {
	tr, src := newTestTranscoder(t)
	a := openArchive(t, tr, src, ArchiveOptions{MaxPart: 100 << 10}) // the room for the index is bigger
	if _, _, err := readArchive(t, a); !errors.Is(err, ErrPartTooBig) {
		t.Fatalf("err = %v", err)
	}
	if n := partsFor(100, 40); n != 3 {
		t.Fatalf("parts = %d", n)
	}
}

// Given up in the middle: ffmpeg stops and the memory is freed.
func TestArchiveClose(t *testing.T) {
	tr, src := newTestTranscoder(t)
	a := openArchive(t, tr, src, ArchiveOptions{})
	if _, err := a.Next(context.Background()); err != nil {
		t.Fatal(err)
	}
	a.Close()
	if n := a.parts[0].File.Held(); n != 0 {
		t.Fatalf("%d bytes still held", n)
	}
	if done, err := a.parts[0].File.Finished(); !done || err == nil && a.failed() != nil {
		t.Fatalf("finished = %v, %v", done, err)
	}
}

// Video in a format that would need encoding again is refused unless allowed.
func TestArchiveRefusesHeavyConvert(t *testing.T) {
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
	_, err := tr.OpenArchive(context.Background(), "/api/stream/test.mkv", ArchiveOptions{})
	if !errors.Is(err, ErrNeedsConvert) {
		t.Fatalf("err = %v", err)
	}
	parts, _, err := readArchive(t, openArchive(t, tr, "/api/stream/test.mkv", ArchiveOptions{Convert: true}))
	if err != nil || len(parts) != 1 {
		t.Fatalf("convert: %+v, %v", parts, err)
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
