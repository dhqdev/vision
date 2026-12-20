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
//
// When the copy would pass maxBytes, the video is compressed to fit: H.264 at
// the bitrate that fills the limit (with a margin), smaller when the bitrate
// is too low for the resolution. ErrTooBig only when not even that fits.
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
	res := &ArchiveFile{Path: out, Width: video.Width, Height: video.Height, Duration: probe.Duration}

	// 1. As it is, when it should fit (or the size is unknown).
	if !surelyTooBig(probe, maxBytes) {
		args := []string{}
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
		err = t.writeArchive(ctx, u, out, args, maxBytes, probe.Duration)
		if err == nil {
			res.Thumb = t.thumbnail(ctx, out, res, dir)
			return res, nil
		}
		if !errors.Is(err, ErrTooBig) {
			return nil, err
		}
	}

	// 2. Too big: compressed to the limit. A file that comes out over it
	// anyway (bitrate swings) is made again with a smaller target.
	if maxBytes <= 0 || probe.Duration <= 0 {
		return nil, ErrTooBig
	}
	fill := archiveFill
	for try := 0; try < 3; try++ {
		plan, ok := planCompression(maxBytes, probe.Duration, video.Width, video.Height, fill)
		if !ok {
			return nil, ErrTooBig
		}
		err = t.writeArchive(ctx, u, out, plan.args, maxBytes, probe.Duration)
		if err == nil {
			res.Width, res.Height = plan.width, plan.height
			res.Thumb = t.thumbnail(ctx, out, res, dir)
			return res, nil
		}
		if !errors.Is(err, ErrTooBig) {
			return nil, err
		}
		fill *= 0.85
	}
	return nil, ErrTooBig
}

// archiveFill is the share of the limit a compressed video aims at: the rest
// is room for the MP4 index and for the bitrate going over the target.
const archiveFill = 0.93

// Audio of a compressed video, and the least video bitrate worth sending.
const (
	archiveAudioBps    = 128_000
	archiveMinVideoBps = 150_000
)

// surelyTooBig reports whether a copy of the source would pass the limit,
// going by its bitrate (so the copy is not even tried).
func surelyTooBig(p *ProbeResult, maxBytes int64) bool {
	if maxBytes <= 0 || p.Duration <= 0 || p.BitRate <= 0 {
		return false
	}
	return p.Duration*float64(p.BitRate)/8 > float64(maxBytes)*1.02
}

type compression struct {
	args          []string
	width, height int
}

// planCompression picks the H.264 bitrate that fills fill × maxBytes over
// duration seconds, and the height that bitrate can carry.
func planCompression(maxBytes int64, duration float64, width, height int, fill float64) (compression, bool) {
	total := float64(maxBytes) * 8 * fill / duration
	videoBps := int64(total) - archiveAudioBps
	if videoBps < archiveMinVideoBps {
		return compression{}, false
	}
	// Below these bitrates a bigger picture only looks worse.
	maxH := 2160
	switch {
	case videoBps < 900_000:
		maxH = 480
	case videoBps < 2_000_000:
		maxH = 720
	case videoBps < 8_000_000:
		maxH = 1080
	}
	c := compression{width: width, height: height}
	args := []string{"-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p"}
	if height > maxH && width > 0 {
		c.height = maxH
		c.width = int(float64(width)*float64(maxH)/float64(height)+1) &^ 1
		args = append(args, "-vf", "scale=-2:"+strconv.Itoa(maxH))
	}
	rate := strconv.FormatInt(videoBps, 10)
	args = append(args, "-b:v", rate, "-maxrate", strconv.FormatInt(videoBps*2, 10), "-bufsize", strconv.FormatInt(videoBps*4, 10),
		"-c:a", "aac", "-b:a", strconv.Itoa(archiveAudioBps), "-ac", "2")
	c.args = args
	return c, true
}

// ErrCut means the MP4 came out shorter than the source.
var ErrCut = errors.New("o vídeo saiu mais curto que o original")

// writeArchive runs ffmpeg from u to out with the codec arguments; ErrTooBig
// when the result passes maxBytes, ErrCut when it lasts less than want seconds
// (nothing incomplete ever goes to the channel).
func (t *Transcoder) writeArchive(ctx context.Context, u, out string, codec []string, maxBytes int64, want float64) error {
	args := []string{"-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-i", u,
		"-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn", "-map_metadata", "-1", "-map_chapters", "-1"}
	args = append(args, codec...)
	if maxBytes > 0 {
		args = append(args, "-fs", strconv.FormatInt(maxBytes+1, 10))
	}
	args = append(args, "-movflags", "+faststart", "-f", "mp4", out)
	var stderr bytes.Buffer
	cmd := exec.CommandContext(ctx, t.ffmpeg, args...)
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return fmt.Errorf("ffmpeg: %s", lastLine(stderr.String(), err))
	}
	st, err := os.Stat(out)
	if err != nil {
		return err
	}
	if maxBytes > 0 && st.Size() > maxBytes {
		return ErrTooBig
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
