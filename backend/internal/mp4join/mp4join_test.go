package mp4join

import (
	"bytes"
	"errors"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func ffmpeg(t *testing.T, args ...string) {
	t.Helper()
	out, err := exec.Command("ffmpeg", append([]string{"-hide_banner", "-loglevel", "error", "-nostdin", "-y"}, args...)...).CombinedOutput()
	if err != nil {
		t.Fatalf("ffmpeg %v: %v\n%s", args, err, out)
	}
}

type packet struct {
	stream string
	pts    float64
	size   string
	flags  string
}

// packets lists the packets of a file as a player reads them: stream, time
// (seconds after the first video frame), size and keyframe flag.
func packets(t *testing.T, file string) []packet {
	t.Helper()
	out, err := exec.Command("ffprobe", "-v", "error", "-show_entries", "packet=stream_index,pts_time,size,flags",
		"-of", "csv=p=0", file).Output()
	if err != nil {
		t.Fatalf("ffprobe %s: %v", file, err)
	}
	var list []packet
	start := math.NaN()
	for _, line := range strings.Split(strings.TrimSpace(string(out)), "\n") {
		f := strings.Split(line, ",")
		if len(f) < 4 {
			continue
		}
		pts, _ := strconv.ParseFloat(f[1], 64)
		if f[0] == "0" && math.IsNaN(start) {
			start = pts
		}
		// D (discard) marks the encoder's priming at the start, which the
		// segment muxer handles with an empty edit instead: not compared.
		list = append(list, packet{stream: f[0], pts: pts, size: f[2], flags: strings.ReplaceAll(f[3], "D", "_")})
	}
	for i := range list {
		list[i].pts -= start
	}
	return list
}

// samePackets checks two files give the player the same packets, at the
// same times (up to the rounding of different time scales), track by track
// (how audio and video interleave in the file may differ).
func samePackets(t *testing.T, got, want []packet) {
	t.Helper()
	byStream := func(l []packet) map[string][]packet {
		m := map[string][]packet{}
		for _, p := range l {
			m[p.stream] = append(m[p.stream], p)
		}
		return m
	}
	g, w := byStream(got), byStream(want)
	if len(g) != len(w) {
		t.Fatalf("%d tracks, want %d", len(g), len(w))
	}
	for s, wl := range w {
		gl := g[s]
		if len(gl) != len(wl) {
			t.Fatalf("track %s: %d packets, want %d", s, len(gl), len(wl))
		}
		for i := range gl {
			if gl[i].size != wl[i].size || gl[i].flags != wl[i].flags || math.Abs(gl[i].pts-wl[i].pts) > 0.002 {
				t.Fatalf("track %s packet %d: got %+v, want %+v", s, i, gl[i], wl[i])
			}
		}
	}
}

func write(t *testing.T, l *Layout, parts []Part, file string) {
	t.Helper()
	var buf bytes.Buffer
	err := l.ReadAt(0, l.Size, &buf, func(i int, off, n int64, w io.Writer) error {
		_, err := io.Copy(w, io.NewSectionReader(parts[i].R, off, n))
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	if int64(buf.Len()) != l.Size {
		t.Fatalf("wrote %d bytes, layout says %d", buf.Len(), l.Size)
	}
	if err := os.WriteFile(file, buf.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
}

func openParts(t *testing.T, files []string) []Part {
	t.Helper()
	var parts []Part
	for _, f := range files {
		fh, err := os.Open(f)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { fh.Close() })
		st, _ := fh.Stat()
		parts = append(parts, Part{R: fh, Size: st.Size()})
	}
	return parts
}

// The joined file has the same packets, at the same times, as the video
// made in one piece: the player cannot tell it was cut.
func TestJoinMatchesWholeFile(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	dir := t.TempDir()
	src := filepath.Join(dir, "src.mkv")
	// H.264 with B-frames (composition offsets, edit list) and AC-3 audio that
	// becomes AAC, as most films the archive gets.
	ffmpeg(t, "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=24", "-f", "lavfi", "-i", "sine=frequency=300:sample_rate=48000",
		"-t", "30", "-c:v", "libx264", "-preset", "ultrafast", "-g", "48", "-bf", "3", "-c:a", "ac3", src)
	codec := []string{"-map", "0:v:0", "-map", "0:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-ac", "2"}
	whole := filepath.Join(dir, "whole.mp4")
	ffmpeg(t, append(append([]string{"-i", src}, codec...), "-movflags", "+faststart", whole)...)
	ffmpeg(t, append(append([]string{"-i", src}, codec...), "-f", "segment", "-segment_time", "10", "-reset_timestamps", "1",
		"-segment_format", "mp4", "-segment_format_options", "movflags=+faststart", filepath.Join(dir, "part_%03d.mp4"))...)
	files, _ := filepath.Glob(filepath.Join(dir, "part_*.mp4"))
	if len(files) < 3 {
		t.Fatalf("parts = %v", files)
	}
	parts := openParts(t, files)
	l, err := Join(parts)
	if err != nil {
		t.Fatal(err)
	}
	if l.Duration < 29.5 || l.Duration > 30.5 {
		t.Fatalf("duration = %.3f", l.Duration)
	}
	joined := filepath.Join(dir, "joined.mp4")
	write(t, l, parts, joined)

	samePackets(t, packets(t, joined), packets(t, whole))
	// Decodes to the end without errors.
	out, err := exec.Command("ffmpeg", "-v", "error", "-i", joined, "-f", "null", "-").CombinedOutput()
	if err != nil || len(bytes.TrimSpace(out)) > 0 {
		t.Fatalf("decode: %v %s", err, out)
	}

	// A seek in the middle of the second part reads only from there.
	var buf bytes.Buffer
	mid := int64(len(l.Header)) + l.Pieces[0].Length + 1000
	var asked []int
	if err := l.ReadAt(mid, 5000, &buf, func(i int, off, n int64, w io.Writer) error {
		asked = append(asked, i)
		_, err := io.Copy(w, io.NewSectionReader(parts[i].R, off, n))
		return err
	}); err != nil || buf.Len() != 5000 || len(asked) != 1 || asked[0] != 1 {
		t.Fatalf("range read: err %v, %d bytes, parts %v", err, buf.Len(), asked)
	}
}

func TestJoinOnePartIsThePart(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	dir := t.TempDir()
	f := filepath.Join(dir, "one.mp4")
	ffmpeg(t, "-f", "lavfi", "-i", "testsrc2=size=160x120:rate=25", "-t", "3", "-c:v", "libx264", "-preset", "ultrafast", "-movflags", "+faststart", f)
	parts := openParts(t, []string{f})
	l, err := Join(parts)
	if err != nil {
		t.Fatal(err)
	}
	joined := filepath.Join(dir, "joined.mp4")
	write(t, l, parts, joined)
	samePackets(t, packets(t, joined), packets(t, f))
}

// A file made as the archive makes them, with a big room for the index that
// was not needed and two audio tracks: the padding is gone, and each language
// can be the first one, with nothing else changed.
func TestAudioFirst(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	dir := t.TempDir()
	f := filepath.Join(dir, "two.mp4")
	ffmpeg(t, "-f", "lavfi", "-i", "testsrc2=size=160x120:rate=25", "-f", "lavfi", "-i", "sine=f=900", "-f", "lavfi", "-i", "sine=f=300", "-f", "lavfi", "-i", "sine=f=100", "-t", "4",
		"-map", "0:v", "-map", "1:a", "-map", "2:a", "-map", "3:a", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-metadata:s:a:0", "language=por", "-metadata:s:a:1", "language=eng",
		"-metadata:s:a:2", "language=spa", "-disposition:a:0", "default", "-disposition:a:1", "0", "-disposition:a:2", "0", "-moov_size", "2000000", f)
	parts := openParts(t, []string{f})
	l, err := Join(parts)
	if err != nil {
		t.Fatal(err)
	}
	if room := parts[0].Size - l.Size; room < 1_900_000 {
		t.Fatalf("only %d bytes of padding went away", room)
	}
	tracks := func(l *Layout, name string) (string, []packet) {
		file := filepath.Join(dir, name)
		write(t, l, parts, file)
		out, err := exec.Command("ffprobe", "-v", "error", "-show_entries", "stream=codec_type:stream_tags=language:stream_disposition=default", "-of", "csv=p=0", file).Output()
		if err != nil {
			t.Fatal(err)
		}
		if out, err := exec.Command("ffmpeg", "-v", "error", "-i", file, "-map", "0", "-f", "null", "-").CombinedOutput(); err != nil || len(bytes.TrimSpace(out)) > 0 {
			t.Fatalf("%s: decode: %v %s", name, err, out)
		}
		return strings.ReplaceAll(strings.TrimSpace(string(out)), "\n", " "), packets(t, file)
	}
	order, plain := tracks(l, "por.mp4")
	if order != "video,1,und audio,1,por audio,0,eng audio,0,spa" {
		t.Fatalf("tracks = %s", order)
	}
	samePackets(t, plain, packets(t, f))
	for n, want := range map[int]string{1: "video,1,und audio,1,eng audio,0,por audio,0,spa", 2: "video,1,und audio,1,spa audio,0,por audio,0,eng"} {
		before := bytes.Clone(l.Header)
		v, err := l.AudioFirst(n)
		if err != nil {
			t.Fatal(err)
		}
		if len(v.Header) != len(l.Header) || v.Size != l.Size || !bytes.Equal(before, l.Header) {
			t.Fatalf("header of %d bytes, was %d; or the plain one changed", len(v.Header), len(l.Header))
		}
		got, list := tracks(v, "first.mp4")
		if got != want {
			t.Fatalf("track %d first: %s, want %s", n, got, want)
		}
		// The packets of the language are those of its track in the plain file.
		var first, same []packet
		for _, p := range list {
			if p.stream == "1" {
				p.stream = ""
				first = append(first, p)
			}
		}
		for _, p := range plain {
			if p.stream == strconv.Itoa(1+n) {
				p.stream = ""
				same = append(same, p)
			}
		}
		samePackets(t, first, same)
	}
	if v, err := l.AudioFirst(0); err != nil || v != l {
		t.Fatalf("the first track first: %v", err)
	}
	if _, err := l.AudioFirst(3); !errors.Is(err, ErrFormat) {
		t.Fatalf("a track that is not there: %v", err)
	}
}

func TestJoinRejectsGarbage(t *testing.T) {
	junk := bytes.Repeat([]byte("not an mp4 "), 100)
	if _, err := Join([]Part{{R: bytes.NewReader(junk), Size: int64(len(junk))}}); err == nil {
		t.Fatal("garbage joined")
	}
	if _, err := Join(nil); err == nil {
		t.Fatal("no parts joined")
	}
}
