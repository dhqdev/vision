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

// The archive keeps the dub and the original audio, in this order, each one
// saying its language: the copy serves who watches either.
func TestArchiveAudio(t *testing.T) {
	file := func(tracks ...ProbeStream) *ProbeResult {
		p := &ProbeResult{Streams: []ProbeStream{{Type: "video"}}}
		for _, s := range tracks {
			s.Type = "audio"
			s.Language = trackLanguage("audio", s.Language, s.Title)
			p.Streams = append(p.Streams, s)
		}
		return p
	}
	aac := func(s ProbeStream) ProbeStream { s.Codec = "aac"; return s }
	cases := []struct {
		name     string
		probe    *ProbeResult
		original string
		dubbed   bool
		want     string // track:code/tag, * when copied
	}{
		{"dual audio, English first", file(ProbeStream{Language: "eng", Default: true}, ProbeStream{Language: "por"}), "en", true, "1:pt/por 0:en/eng"},
		{"only the original", file(ProbeStream{Language: "eng"}), "en", false, "0:en/eng"},
		{"of each language the default one", file(ProbeStream{Language: "eng"}, aac(ProbeStream{Language: "eng", Default: true}), ProbeStream{Language: "por"}), "en", true, "2:pt/por 1:en/eng*"},
		{"never commentary", file(aac(ProbeStream{Language: "eng", Title: "Commentary", Default: true}), ProbeStream{Language: "eng"}), "en", false, "1:en/eng"},
		{"commentary is better than silence", file(ProbeStream{Language: "eng", Title: "Commentary"}), "en", false, "0:en/eng"},
		{"many languages: the title's own is not lost", file(ProbeStream{Language: "eng", Default: true}, ProbeStream{Language: "spa"}, ProbeStream{Language: "fre"}, ProbeStream{Language: "jpn"}, ProbeStream{Language: "por"}), "ja", true, "4:pt/por 3:ja/jpn 0:en/eng"},
		{"original not known: the default track", file(ProbeStream{Language: "por"}, ProbeStream{Language: "eng"}, ProbeStream{Language: "jpn", Default: true}), "", true, "0:pt/por 2:ja/jpn 1:en/eng"},
		{"original not known, dubbed by default: English", file(ProbeStream{Language: "por", Default: true}, ProbeStream{Language: "rus"}, ProbeStream{Language: "eng"}), "", true, "0:pt/por 2:en/eng 1:ru/rus"},
		{"one track that does not say, dubbed release", file(ProbeStream{}), "en", true, "0:pt/por"},
		{"one track that does not say", file(ProbeStream{Language: "und"}), "en", false, "0:en/eng"},
		{"one track that does not say, original not known", file(ProbeStream{}), "", false, "0:original/und"},
		{"two tracks that do not say, dubbed release", file(ProbeStream{}, ProbeStream{}, ProbeStream{}), "en", true, "0:pt/und 1:en/und"},
		{"a dub that does not say next to English", file(ProbeStream{Language: "eng"}, ProbeStream{}), "en", true, "1:pt/und 0:en/eng"},
		{"Brazilian film", file(ProbeStream{}), "pt", false, "0:pt/por"},
		{"a language without a short code", file(ProbeStream{Language: "fil"}), "tl", false, "0:fil/fil"},
		{"silent film", file(), "en", false, ""},
	}
	for _, c := range cases {
		var got []string
		for _, a := range archiveAudio(c.probe, c.original, c.dubbed) {
			s := fmt.Sprintf("%d:%s/%s", a.n, a.code, a.tag)
			if a.copy {
				s += "*"
			}
			got = append(got, s)
		}
		if strings.Join(got, " ") != c.want {
			t.Errorf("%s: %v, want %s", c.name, got, c.want)
		}
	}
}

// The same with a real file, whole and in parts: English AC-3 first, the dub
// in AAC, commentary. The parts join back with every track in place.
func TestArchiveTwoLanguages(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	mkv := filepath.Join(t.TempDir(), "dual.mkv")
	if out, err := exec.Command("ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=d=12:s=320x240:r=24",
		"-f", "lavfi", "-i", "sine=f=300:d=12", "-f", "lavfi", "-i", "sine=f=900:d=12", "-f", "lavfi", "-i", "sine=f=2000:d=12", "-map", "0:v", "-map", "1:a", "-map", "3:a", "-map", "2:a",
		"-c:v", "libx264", "-preset", "ultrafast", "-g", "24", "-c:a:0", "ac3", "-c:a:1", "ac3", "-c:a:2", "aac",
		"-metadata:s:a:0", "language=eng", "-disposition:a:0", "default", "-metadata:s:a:1", "language=eng", "-metadata:s:a:1", "title=Commentary", "-metadata:s:a:2", "language=por", "-disposition:a:2", "0",
		"-y", mkv).CombinedOutput(); err != nil {
		t.Fatalf("%v %s", err, out)
	}
	tr := testTranscoderFor(t, mkv)
	for _, try := range []int{0, 1} { // one MP4, then two parts
		a := openArchive(t, tr, "/api/stream/test.mkv", ArchiveOptions{Original: "en", Dubbed: true, Try: try})
		if !slices.Equal(a.Audio, []string{"pt", "en"}) {
			t.Fatalf("audio = %v", a.Audio)
		}
		parts, joined, err := readArchive(t, a)
		if err != nil || len(parts) != try+1 {
			t.Fatalf("%d parts, %v", len(parts), err)
		}
		files := []string{}
		var made []mp4join.Part
		for _, p := range parts {
			files = append(files, p.path)
			f, err := os.Open(p.path)
			if err != nil {
				t.Fatal(err)
			}
			defer f.Close()
			made = append(made, mp4join.Part{R: f, Size: p.size})
		}
		if joined != nil {
			whole := filepath.Join(t.TempDir(), "whole.mp4")
			w, _ := os.Create(whole)
			if err := joined.ReadAt(0, joined.Size, w, func(i int, off, n int64, w io.Writer) error {
				_, err := io.Copy(w, io.NewSectionReader(made[i].R, off, n))
				return err
			}); err != nil {
				t.Fatal(err)
			}
			w.Close()
			files = append(files, whole)
		}
		for _, f := range files {
			out, err := exec.Command("ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=codec_name:stream_tags=language:stream_disposition=default", "-of", "csv=p=0", f).Output()
			if want := "aac,1,por\naac,0,eng\n"; err != nil || string(out) != want {
				t.Fatalf("%s: audio tracks %q, want %q (%v)", filepath.Base(f), out, want, err)
			}
			// Each language with its own sound.
			for n, hz := range []int{900, 300} {
				if got := pitch(t, f, n); got < hz-30 || got > hz+30 {
					t.Fatalf("%s: track %d sounds at %d Hz, want %d", filepath.Base(f), n, got, hz)
				}
			}
		}
	}
}

// pitch counts how often the sound of an audio track crosses zero.
func pitch(t *testing.T, file string, track int) int {
	t.Helper()
	out, err := exec.Command("ffmpeg", "-hide_banner", "-loglevel", "error", "-ss", "2", "-i", file, "-map", fmt.Sprintf("0:a:%d", track), "-t", "1", "-ac", "1", "-ar", "48000", "-f", "s16le", "-").Output()
	if err != nil || len(out) < 2 {
		t.Fatalf("%s: %v", file, err)
	}
	n, last := 0, int16(0)
	for i := 0; i+1 < len(out); i += 2 {
		v := int16(uint16(out[i]) | uint16(out[i+1])<<8)
		if last < 0 && v >= 0 {
			n++
		}
		last = v
	}
	return n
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
