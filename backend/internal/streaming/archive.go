package streaming

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	"github.com/dhqdev/vision/backend/internal/mp4join"
)

// ArchivePart is one MP4 of the archive. Every part plays on its own (in the
// Telegram app it is a video like any other) and the parts joined in order
// are the whole film (see package mp4join).
type ArchivePart struct {
	Path     string
	Size     int64
	Duration float64
	Thumb    []byte // JPEG of up to 320 px (Telegram's limit), may be nil
}

// ArchiveFile is the video made for the Telegram archive: one MP4, or more
// when it is bigger than one Telegram message can take.
type ArchiveFile struct {
	Parts    []ArchivePart
	Width    int
	Height   int
	Duration float64
	// Joined is the film as one MP4 over the parts (nil with one part).
	Joined *mp4join.Layout
}

// ArchiveOptions say how the archive is made.
type ArchiveOptions struct {
	// MaxPart is the biggest MP4 one message takes; a bigger video goes in
	// parts cut by time (0: one MP4 whatever the size).
	MaxPart int64
	// Convert lets a video in a format MP4 does not play well (not H.264 or
	// HEVC) be encoded again to H.264, which takes a lot of CPU for hours.
	// Off, such a source is refused.
	Convert bool
}

// ErrNoSpace means the server disk has no room for the MP4 being made.
var ErrNoSpace = errors.New("falta espaço em disco no servidor para preparar o vídeo")

// ErrNeedsConvert means the video would have to be encoded again.
var ErrNeedsConvert = errors.New("o vídeo precisaria ser convertido para H.264, o que pesa muito no servidor")

// partFill is how full of the limit the parts are planned (the size of a
// part cut by time is known only after it is made).
const partFill = 0.85

// PrepareArchive writes src (a signed Vision stream path) as MP4 with the
// index at the start (+faststart: Telegram plays it without downloading it
// all) inside dir. H.264 and HEVC are copied, never compressed again; other
// video is encoded to H.264 only when o.Convert allows. The audio is copied
// when it is AAC or MP3 and becomes stereo AAC otherwise (light).
//
// A video bigger than o.MaxPart goes straight into parts cut by time, each a
// complete MP4 that plays alone, in the same single pass of ffmpeg (nothing
// is written twice).
//
// It is made to weigh little on the server: ffmpeg runs with the lowest CPU
// and disk priority, only remuxes in the normal case and reads the source once.
func (t *Transcoder) PrepareArchive(ctx context.Context, src, dir string, o ArchiveOptions) (*ArchiveFile, error) {
	u, err := t.sourceURL(src)
	if err != nil {
		return nil, err
	}
	probe, err := t.probe(ctx, src)
	if err != nil {
		return nil, err
	}
	var video *ProbeStream
	audioCopy := false
	for i := range probe.Streams {
		s := &probe.Streams[i]
		if s.Type == "video" && video == nil && s.Codec != "mjpeg" && s.Codec != "png" {
			video = s
		}
		if s.Type == "audio" && !audioCopy && (s.Codec == "aac" || s.Codec == "mp3") {
			audioCopy = true
		}
	}
	if video == nil {
		return nil, errors.New("a fonte não tem faixa de vídeo")
	}
	// The MP4 is about the size of the source: no room, no start (a full
	// disk would stop the whole server, not just this upload).
	est := int64(probe.Duration * float64(probe.BitRate) / 8)
	if est > 0 {
		if free, ok := freeBytes(dir); ok && free < est+est/20+1<<30 {
			return nil, fmt.Errorf("%w (precisa de %d MB, há %d MB livres)", ErrNoSpace, (est+est/20+1<<30)>>20, free>>20)
		}
	}
	args := []string{}
	switch video.Codec {
	case "h264":
		args = append(args, "-c:v", "copy")
	case "hevc":
		args = append(args, "-c:v", "copy", "-tag:v", "hvc1")
	default:
		if !o.Convert {
			return nil, fmt.Errorf("%w (vídeo em %s): escolha outra fonte ou ligue \"Converter outros formatos\" na aba Telegram", ErrNeedsConvert, strings.ToUpper(video.Codec))
		}
		args = append(args, "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-threads", "1")
	}
	if audioCopy {
		args = append(args, "-c:a", "copy")
	} else {
		args = append(args, "-c:a", "aac", "-b:a", "192k", "-ac", "2")
	}
	res := &ArchiveFile{Width: video.Width, Height: video.Height, Duration: probe.Duration}
	var paths []string
	if n := partsFor(est, o.MaxPart); n > 1 {
		if paths, err = t.writeParts(ctx, u, dir, "parte", args, probe.Duration/float64(n)); err != nil {
			return nil, err
		}
	} else {
		out := filepath.Join(dir, "video.mp4")
		if err := t.writeArchive(ctx, u, out, args); err != nil {
			return nil, err
		}
		paths = []string{out}
	}
	// Planned by an estimate: what still came out too big is cut again (rare).
	if o.MaxPart > 0 {
		if paths, err = t.fitParts(ctx, dir, paths, o.MaxPart); err != nil {
			return nil, err
		}
	}
	for _, p := range paths {
		st, err := os.Stat(p)
		if err != nil {
			return nil, err
		}
		d, err := t.fileDuration(ctx, p)
		if err != nil {
			return nil, err
		}
		res.Parts = append(res.Parts, ArchivePart{Path: p, Size: st.Size(), Duration: d})
	}
	got := 0.0
	if len(res.Parts) > 1 {
		// The app plays the parts as one MP4: make sure they join before
		// anything goes to the channel.
		if res.Joined, err = joinFiles(paths); err != nil {
			return nil, fmt.Errorf("as partes do vídeo não se juntam: %w", err)
		}
		got = res.Joined.Duration
	} else {
		got = res.Parts[0].Duration
	}
	// Nothing incomplete ever goes to the channel.
	if want := probe.Duration; want > 0 && got < want-max(2, want*0.01) {
		return nil, fmt.Errorf("%w (%.0f de %.0f s)", ErrCut, got, want)
	}
	for i := range res.Parts {
		res.Parts[i].Thumb = t.thumbnail(ctx, res.Parts[i].Path, res.Parts[i].Duration, res.Width, res.Height, dir)
	}
	return res, nil
}

// partsFor is how many parts a video of about est bytes needs.
func partsFor(est, maxPart int64) int {
	if est <= 0 || maxPart <= 0 || float64(est) <= float64(maxPart)*0.95 {
		return 1
	}
	return int(math.Ceil(float64(est) / (float64(maxPart) * partFill)))
}

// fitParts cuts again, in time, any part bigger than maxPart.
func (t *Transcoder) fitParts(ctx context.Context, dir string, paths []string, maxPart int64) ([]string, error) {
	var out []string
	for i, p := range paths {
		st, err := os.Stat(p)
		if err != nil {
			return nil, err
		}
		if st.Size() <= maxPart {
			out = append(out, p)
			continue
		}
		d, err := t.fileDuration(ctx, p)
		if err != nil {
			return nil, err
		}
		n := partsFor(st.Size(), maxPart)
		// -ignore_editlist: every sample of the part goes to one of the new
		// ones (an edit list would drop the audio before the first frame).
		pieces, err := t.writeParts(ctx, p, dir, fmt.Sprintf("corte%d", i), []string{"-c", "copy"}, d/float64(n), "-ignore_editlist", "1")
		if err != nil {
			return nil, err
		}
		for _, q := range pieces {
			if st, err := os.Stat(q); err != nil || st.Size() > maxPart {
				return nil, fmt.Errorf("não deu para cortar o vídeo em partes de até %d MB", maxPart>>20)
			}
		}
		_ = os.Remove(p)
		out = append(out, pieces...)
	}
	return out, nil
}

// writeParts runs ffmpeg (at low priority) from in to MP4 parts of about
// every seconds each, cut on keyframes (each part starts on one, so it plays
// alone), in dir as <name>_000.mp4, <name>_001.mp4…
func (t *Transcoder) writeParts(ctx context.Context, in, dir, name string, codec []string, every float64, inputOpts ...string) ([]string, error) {
	args := append([]string{"-hide_banner", "-loglevel", "error", "-nostdin", "-y"}, inputOpts...)
	args = append(args, "-i", in, "-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn", "-map_metadata", "-1", "-map_chapters", "-1")
	args = append(args, codec...)
	args = append(args, "-f", "segment", "-segment_time", strconv.FormatFloat(max(every, 1), 'f', 3, 64), "-reset_timestamps", "1",
		"-segment_format", "mp4", "-segment_format_options", "movflags=+faststart", filepath.Join(dir, name+"_%03d.mp4"))
	var stderr bytes.Buffer
	cmd := lowPriority(ctx, t.ffmpeg, args...)
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, fmt.Errorf("ffmpeg: %s", lastLine(stderr.String(), err))
	}
	paths, _ := filepath.Glob(filepath.Join(dir, name+"_[0-9][0-9][0-9].mp4"))
	if len(paths) == 0 {
		return nil, errors.New("ffmpeg não gerou nenhuma parte")
	}
	sort.Strings(paths)
	return paths, nil
}

// joinFiles joins local MP4 parts (the check before the upload).
func joinFiles(paths []string) (*mp4join.Layout, error) {
	parts := make([]mp4join.Part, 0, len(paths))
	for _, p := range paths {
		f, err := os.Open(p)
		if err != nil {
			return nil, err
		}
		defer f.Close()
		st, err := f.Stat()
		if err != nil {
			return nil, err
		}
		parts = append(parts, mp4join.Part{R: f, Size: st.Size()})
	}
	return mp4join.Join(parts)
}

// ErrCut means the MP4 came out shorter than the source.
var ErrCut = errors.New("o vídeo saiu mais curto que o original")

// writeArchive runs ffmpeg (at low priority) from u to one MP4 with the
// codec arguments.
func (t *Transcoder) writeArchive(ctx context.Context, u, out string, codec []string) error {
	args := []string{"-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-i", u,
		"-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn", "-map_metadata", "-1", "-map_chapters", "-1"}
	args = append(args, codec...)
	args = append(args, "-movflags", "+faststart", "-f", "mp4", out)
	var stderr bytes.Buffer
	cmd := lowPriority(ctx, t.ffmpeg, args...)
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return fmt.Errorf("ffmpeg: %s", lastLine(stderr.String(), err))
	}
	_, err := os.Stat(out)
	return err
}

// fileDuration reads how long a local media file lasts.
func (t *Transcoder) fileDuration(ctx context.Context, file string) (float64, error) {
	out, err := exec.CommandContext(ctx, t.ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file).Output()
	if err != nil {
		return 0, fmt.Errorf("ffprobe: %w", err)
	}
	return strconv.ParseFloat(strings.TrimSpace(string(out)), 64)
}

// thumbnail grabs a frame at about 10% of a part.
func (t *Transcoder) thumbnail(ctx context.Context, file string, duration float64, width, height int, dir string) []byte {
	jpg := filepath.Join(dir, "thumb.jpg")
	defer os.Remove(jpg)
	at := 0.0
	if duration > 30 {
		at = duration * 0.1
	}
	scale := "scale=320:-2"
	if height > width {
		scale = "scale=-2:320"
	}
	cmd := lowPriority(ctx, t.ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
		"-ss", strconv.FormatFloat(at, 'f', 2, 64), "-i", file, "-frames:v", "1", "-vf", scale, "-q:v", "5", jpg)
	if err := cmd.Run(); err != nil {
		return nil
	}
	b, err := os.ReadFile(jpg)
	if err != nil || len(b) == 0 || len(b) >= 200_000 {
		return nil
	}
	return b
}

func lastLine(s string, err error) string {
	lines := strings.Split(strings.TrimSpace(s), "\n")
	if l := strings.TrimSpace(lines[len(lines)-1]); l != "" {
		if len(l) > 300 {
			l = l[:300]
		}
		return l
	}
	return err.Error()
}

// HLSActive counts the running HLS sessions.
func (t *Transcoder) HLSActive() int {
	t.hls.mu.Lock()
	defer t.hls.mu.Unlock()
	return len(t.hls.sessions)
}
