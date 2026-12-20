package streaming

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
)

// ArchiveFile is an MP4 made for the Telegram archive.
type ArchiveFile struct {
	Path     string
	Width    int
	Height   int
	Duration float64
	Thumb    []byte // JPEG of up to 320 px (Telegram's limit), may be nil
}

// ErrNoSpace means the server disk has no room for the MP4 being made.
var ErrNoSpace = errors.New("falta espaço em disco no servidor para preparar o vídeo")

// PrepareArchive writes src (a signed Vision stream path) as an MP4 with the
// index at the start (+faststart: Telegram plays it without downloading it
// all) inside dir. H.264 and HEVC are copied, never compressed again (a video
// over the Telegram limit is sent in parts); other video is encoded to H.264.
// The audio becomes stereo AAC unless it already is AAC.
//
// It is made to weigh little on the server while people watch: ffmpeg runs
// with the lowest CPU and disk priority, the encode (rare) with few threads.
func (t *Transcoder) PrepareArchive(ctx context.Context, src, dir string) (*ArchiveFile, error) {
	u, err := t.sourceURL(src)
	if err != nil {
		return nil, err
	}
	probe, err := t.probe(ctx, src)
	if err != nil {
		return nil, err
	}
	var video *ProbeStream
	audioAAC := false
	for i := range probe.Streams {
		s := &probe.Streams[i]
		if s.Type == "video" && video == nil && s.Codec != "mjpeg" && s.Codec != "png" {
			video = s
		}
		if s.Type == "audio" && !audioAAC && s.Codec == "aac" && s.Channels <= 2 {
			audioAAC = true
		}
	}
	if video == nil {
		return nil, errors.New("a fonte não tem faixa de vídeo")
	}
	// The MP4 is about the size of the source: no room, no start (a full
	// disk would stop the whole server, not just this upload).
	if need := int64(probe.Duration * float64(probe.BitRate) / 8); need > 0 {
		if free, ok := freeBytes(dir); ok && free < need+need/20+1<<30 {
			return nil, fmt.Errorf("%w (precisa de %d MB, há %d MB livres)", ErrNoSpace, (need+need/20+1<<30)>>20, free>>20)
		}
	}
	args := []string{}
	switch video.Codec {
	case "h264":
		args = append(args, "-c:v", "copy")
	case "hevc":
		args = append(args, "-c:v", "copy", "-tag:v", "hvc1")
	default:
		args = append(args, "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-threads", "2")
	}
	if audioAAC {
		args = append(args, "-c:a", "copy")
	} else {
		args = append(args, "-c:a", "aac", "-b:a", "192k", "-ac", "2")
	}
	out := filepath.Join(dir, "video.mp4")
	if err := t.writeArchive(ctx, u, out, args, probe.Duration); err != nil {
		return nil, err
	}
	res := &ArchiveFile{Path: out, Width: video.Width, Height: video.Height, Duration: probe.Duration}
	res.Thumb = t.thumbnail(ctx, out, res, dir)
	return res, nil
}

// ErrCut means the MP4 came out shorter than the source.
var ErrCut = errors.New("o vídeo saiu mais curto que o original")

// writeArchive runs ffmpeg (at low priority) from u to out with the codec
// arguments; ErrCut when the result lasts less than want seconds (nothing
// incomplete ever goes to the channel).
func (t *Transcoder) writeArchive(ctx context.Context, u, out string, codec []string, want float64) error {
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
	if _, err := os.Stat(out); err != nil {
		return err
	}
	if want > 0 {
		got, err := t.fileDuration(ctx, out)
		if err != nil {
			return err
		}
		if got < want-max(2, want*0.01) {
			return fmt.Errorf("%w (%.0f de %.0f s)", ErrCut, got, want)
		}
	}
	return nil
}

// fileDuration reads how long a local media file lasts.
func (t *Transcoder) fileDuration(ctx context.Context, file string) (float64, error) {
	out, err := exec.CommandContext(ctx, t.ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file).Output()
	if err != nil {
		return 0, fmt.Errorf("ffprobe: %w", err)
	}
	return strconv.ParseFloat(strings.TrimSpace(string(out)), 64)
}

// thumbnail grabs a frame at about 10% of the film.
func (t *Transcoder) thumbnail(ctx context.Context, file string, a *ArchiveFile, dir string) []byte {
	jpg := filepath.Join(dir, "thumb.jpg")
	at := 0.0
	if a.Duration > 30 {
		at = a.Duration * 0.1
	}
	scale := "scale=320:-2"
	if a.Height > a.Width {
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
