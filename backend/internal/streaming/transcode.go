package streaming

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os/exec"
	"strconv"
	"strings"
	"time"
)

// Transcoder remuxes/transcodes any source to fragmented MP4 with ffmpeg so
// browsers can play MKV/AVI/HEVC/AC3 files. It reads from Vision's own signed
// endpoints over loopback, so SSRF rules and torrent streaming are reused.
type Transcoder struct {
	ffmpeg, ffprobe string
	internalURL     string
	allowVideo      bool
	sem             chan struct{}
	log             *slog.Logger
}

// NewTranscoder returns nil when ffmpeg/ffprobe are not installed.
func NewTranscoder(ffmpeg, ffprobe, internalURL string, allowVideo bool, maxConcurrent int, log *slog.Logger) *Transcoder {
	fp, err1 := exec.LookPath(ffmpeg)
	pp, err2 := exec.LookPath(ffprobe)
	if err1 != nil || err2 != nil {
		return nil
	}
	if maxConcurrent < 1 {
		maxConcurrent = 2
	}
	return &Transcoder{ffmpeg: fp, ffprobe: pp, internalURL: strings.TrimRight(internalURL, "/"), allowVideo: allowVideo,
		sem: make(chan struct{}, maxConcurrent), log: log}
}

// Version returns the ffmpeg version line.
func (t *Transcoder) Version() string {
	out, err := exec.Command(t.ffmpeg, "-version").Output()
	if err != nil {
		return ""
	}
	line, _, _ := strings.Cut(string(out), "\n")
	line, _, _ = strings.Cut(line, " Copyright")
	return strings.TrimSpace(line)
}

// ProbeStream is one stream reported by ffprobe.
type ProbeStream struct {
	Index    int    `json:"index"`
	Type     string `json:"type"`
	Codec    string `json:"codec"`
	Profile  string `json:"profile,omitempty"`
	Width    int    `json:"width,omitempty"`
	Height   int    `json:"height,omitempty"`
	Channels int    `json:"channels,omitempty"`
	Language string `json:"language,omitempty"`
	Title    string `json:"title,omitempty"`
	Default  bool   `json:"default,omitempty"`
}

// ProbeResult summarizes a media file.
type ProbeResult struct {
	Format          string        `json:"format"`
	Duration        float64       `json:"duration"`
	BitRate         int64         `json:"bitRate,omitempty"`
	Streams         []ProbeStream `json:"streams"`
	BrowserPlayable bool          `json:"browserPlayable"`
	VideoCopy       bool          `json:"videoCopy"`
}

// errors.
var errBadSource = errors.New("src must be a signed Vision stream path")

func (t *Transcoder) sourceURL(src string) (string, error) {
	if !strings.HasPrefix(src, "/api/stream/") {
		return "", errBadSource
	}
	return t.internalURL + src, nil
}

// Probe runs ffprobe on a Vision stream path.
func (t *Transcoder) Probe(ctx context.Context, src string) (*ProbeResult, error) {
	u, err := t.sourceURL(src)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, t.ffprobe, "-v", "error", "-print_format", "json", "-show_format", "-show_streams", u)
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("ffprobe failed: %w", err)
	}
	var raw struct {
		Format struct {
			FormatName string `json:"format_name"`
			Duration   string `json:"duration"`
			BitRate    string `json:"bit_rate"`
		} `json:"format"`
		Streams []struct {
			Index       int               `json:"index"`
			CodecType   string            `json:"codec_type"`
			CodecName   string            `json:"codec_name"`
			Profile     string            `json:"profile"`
			Width       int               `json:"width"`
			Height      int               `json:"height"`
			Channels    int               `json:"channels"`
			Tags        map[string]string `json:"tags"`
			Disposition map[string]int    `json:"disposition"`
		} `json:"streams"`
	}
	if err := json.Unmarshal(out, &raw); err != nil {
		return nil, err
	}
	res := &ProbeResult{Format: raw.Format.FormatName, Streams: []ProbeStream{}}
	res.Duration, _ = strconv.ParseFloat(raw.Format.Duration, 64)
	res.BitRate, _ = strconv.ParseInt(raw.Format.BitRate, 10, 64)
	videoOK, audioOK := false, true
	for _, s := range raw.Streams {
		ps := ProbeStream{Index: s.Index, Type: s.CodecType, Codec: s.CodecName, Profile: s.Profile, Width: s.Width,
			Height: s.Height, Channels: s.Channels, Language: s.Tags["language"], Title: s.Tags["title"], Default: s.Disposition["default"] == 1}
		res.Streams = append(res.Streams, ps)
		switch s.CodecType {
		case "video":
			if s.CodecName == "h264" || s.CodecName == "vp9" || s.CodecName == "av1" || s.CodecName == "vp8" {
				videoOK = true
			}
		case "audio":
			if !(s.CodecName == "aac" || s.CodecName == "mp3" || s.CodecName == "opus" || s.CodecName == "vorbis" || s.CodecName == "flac") {
				audioOK = false
			}
		}
	}
	containerOK := strings.Contains(res.Format, "mp4") || strings.Contains(res.Format, "webm")
	res.BrowserPlayable = containerOK && videoOK && audioOK
	res.VideoCopy = videoOK || !t.allowVideo
	return res, nil
}

// ServeHTTP streams fragmented MP4. Query: src (Vision stream path), t (start
// seconds), audio (audio stream index among audio tracks, default 0).
func (t *Transcoder) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	src := q.Get("src")
	u, err := t.sourceURL(src)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	select {
	case t.sem <- struct{}{}:
		defer func() { <-t.sem }()
	default:
		http.Error(w, "too many concurrent transcodes", http.StatusTooManyRequests)
		return
	}
	start, _ := strconv.ParseFloat(q.Get("t"), 64)
	audio, _ := strconv.Atoi(q.Get("audio"))
	copyVideo := true
	if probe, err := t.Probe(r.Context(), src); err == nil {
		copyVideo = probe.VideoCopy
		if probe.Duration > 0 {
			w.Header().Set("X-Vision-Duration", strconv.FormatFloat(probe.Duration, 'f', 3, 64))
		}
	}
	args := []string{"-hide_banner", "-loglevel", "error", "-nostdin"}
	if start > 0 {
		args = append(args, "-ss", strconv.FormatFloat(start, 'f', 3, 64))
	}
	args = append(args, "-i", u, "-map", "0:v:0", "-map", fmt.Sprintf("0:a:%d?", audio), "-sn", "-dn")
	if copyVideo {
		args = append(args, "-c:v", "copy")
	} else {
		args = append(args, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p")
	}
	args = append(args, "-c:a", "aac", "-b:a", "192k", "-ac", "2",
		"-f", "mp4", "-movflags", "frag_keyframe+empty_moov+default_base_moof", "pipe:1")

	cmd := exec.CommandContext(r.Context(), t.ffmpeg, args...)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		http.Error(w, "ffmpeg error", http.StatusInternalServerError)
		return
	}
	var stderr strings.Builder
	cmd.Stderr = &limitedWriter{w: &stderr, n: 4096}
	if err := cmd.Start(); err != nil {
		http.Error(w, "ffmpeg failed to start", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "video/mp4")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Vision-Transcode", map[bool]string{true: "remux", false: "transcode"}[copyVideo])
	w.WriteHeader(http.StatusOK)
	_, _ = io.CopyBuffer(w, stdout, make([]byte, 256<<10))
	if err := cmd.Wait(); err != nil && r.Context().Err() == nil {
		t.log.Warn("ffmpeg exited with error", "err", err, "stderr", stderr.String())
	}
}

type limitedWriter struct {
	w io.Writer
	n int
}

func (l *limitedWriter) Write(p []byte) (int, error) {
	total := len(p)
	if l.n <= 0 {
		return total, nil
	}
	if len(p) > l.n {
		p = p[:l.n]
	}
	l.n -= len(p)
	_, err := l.w.Write(p)
	return total, err
}
