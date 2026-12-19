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

// ErrTooBig means the MP4 would pass the size limit.
var ErrTooBig = errors.New("o vídeo passa do tamanho máximo do Telegram")

// PrepareArchive writes src (a signed Vision stream path) as an MP4 with the
// index at the start (+faststart: Telegram plays it without downloading it
// all) inside dir. H.264 and HEVC are copied; other video is encoded to
// H.264. The audio becomes stereo AAC unless it already is AAC.
func (t *Transcoder) PrepareArchive(ctx context.Context, src, dir string, maxBytes int64) (*ArchiveFile, error) {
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
	out := filepath.Join(dir, "video.mp4")
	args := []string{"-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-i", u,
		"-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn", "-map_metadata", "-1", "-map_chapters", "-1"}
	switch video.Codec {
	case "h264":
		args = append(args, "-c:v", "copy")
	case "hevc":
		args = append(args, "-c:v", "copy", "-tag:v", "hvc1")
	default:
		args = append(args, "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p")
	}
	if audioAAC {
		args = append(args, "-c:a", "copy")
	} else {
		args = append(args, "-c:a", "aac", "-b:a", "192k", "-ac", "2")
	}
	if maxBytes > 0 {
		args = append(args, "-fs", strconv.FormatInt(maxBytes+1, 10))
	}
	args = append(args, "-movflags", "+faststart", "-f", "mp4", out)
	var stderr bytes.Buffer
	cmd := exec.CommandContext(ctx, t.ffmpeg, args...)
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, fmt.Errorf("ffmpeg: %s", lastLine(stderr.String(), err))
	}
	st, err := os.Stat(out)
	if err != nil {
		return nil, err
	}
	if maxBytes > 0 && st.Size() > maxBytes {
		return nil, ErrTooBig
	}
	res := &ArchiveFile{Path: out, Width: video.Width, Height: video.Height, Duration: probe.Duration}
	res.Thumb = t.thumbnail(ctx, out, res, dir)
	return res, nil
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
	cmd := exec.CommandContext(ctx, t.ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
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
