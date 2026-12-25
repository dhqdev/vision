package streaming

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os/exec"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"

	"github.com/dhqdev/vision/backend/internal/cache"
)

// Transcoder remuxes/transcodes any source to fragmented MP4 with ffmpeg so
// browsers can play MKV/AVI/HEVC/AC3 files. It reads from Vision's own signed
// endpoints over loopback, so SSRF rules and torrent streaming are reused.
type Transcoder struct {
	ffmpeg, ffprobe string
	internalURL     string
	allowVideo      bool
	readRate        bool // ffmpeg >= 6.1: -readrate with an initial burst
	// Conversions running at once. Re-encoding the video takes most of a CPU
	// and some 400 MB; changing only the audio (every dual-audio film whose
	// first track is not the language asked for), 3% of a CPU and 70 MB.
	videoSlots chan struct{}
	audioSlots chan struct{}
	slotWait   time.Duration
	log        *slog.Logger

	probeMu sync.Mutex
	probes  map[string]*probeEntry

	hls hlsSessions

	keyframes    *cache.Cache[*videoIndex] // see videoIndex
	keyframesRun singleflight.Group
	frames       *cache.Cache[[]byte] // JPEGs, see Frame
	frameSlots   chan struct{}
	toneOnce     sync.Once
	toneMaps     bool // ffmpeg can turn HDR into ordinary colours
}

// probeEntry caches one ffprobe result: the player asks for the duration and
// the transcoder needs the codecs of the same source, seconds apart, and on a
// torrent each probe costs several seconds.
type probeEntry struct {
	done chan struct{}
	res  *ProbeResult
	err  error
	at   time.Time
}

const probeTTL = 30 * time.Minute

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
	t := &Transcoder{ffmpeg: fp, ffprobe: pp, internalURL: strings.TrimRight(internalURL, "/"), allowVideo: allowVideo,
		videoSlots: make(chan struct{}, maxConcurrent), audioSlots: make(chan struct{}, min(24, 4+2*runtime.GOMAXPROCS(0))),
		slotWait: 3 * time.Second, log: log, probes: map[string]*probeEntry{},
		keyframes: cache.New[*videoIndex](keyframesFilms), frames: cache.New[[]byte](framesKept), frameSlots: make(chan struct{}, framesAtOnce)}
	t.readRate = supportsReadRate(t.Version())
	t.hls.init(maxConcurrent + 1)
	return t
}

var reFFmpegVersion = regexp.MustCompile(`version n?(\d+)\.(\d+)`)

// supportsReadRate tells whether ffmpeg knows -readrate_initial_burst (6.1+).
func supportsReadRate(version string) bool {
	m := reFFmpegVersion.FindStringSubmatch(version)
	if m == nil {
		return false
	}
	major, _ := strconv.Atoi(m[1])
	minor, _ := strconv.Atoi(m[2])
	return major > 6 || (major == 6 && minor >= 1)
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
	VideoCodec      string        `json:"videoCodec,omitempty"`
	// Picked is the audio track (index among the audio tracks) the server
	// converts when only a language was asked for (?lang=, ?orig=).
	Picked int `json:"picked"`

	frameRate  float64 // of the video (0: unknown)
	sampleRate float64 // highest of the audio tracks (0: unknown)
}

// errors.
var errBadSource = errors.New("src must be a signed Vision stream path")

func (t *Transcoder) sourceURL(src string) (string, error) {
	if !strings.HasPrefix(src, "/api/stream/") {
		return "", errBadSource
	}
	return t.internalURL + src, nil
}

// Probe runs ffprobe on a Vision stream path. Results are cached per source
// and concurrent calls for the same source share one ffprobe run.
func (t *Transcoder) Probe(ctx context.Context, src string) (*ProbeResult, error) {
	if _, err := t.sourceURL(src); err != nil {
		return nil, err
	}
	key := probeKey(src)
	t.probeMu.Lock()
	e := t.probes[key]
	if e != nil {
		select {
		case <-e.done:
			if e.err != nil || time.Since(e.at) > probeTTL {
				e = nil // failed or stale: run again
			}
		default: // running: wait for it
		}
	}
	if e == nil {
		e = &probeEntry{done: make(chan struct{})}
		t.probes[key] = e
		for k, old := range t.probes { // keep the cache small
			select {
			case <-old.done:
				if time.Since(old.at) > probeTTL || len(t.probes) > 256 {
					delete(t.probes, k)
				}
			default:
			}
		}
		go func() {
			// Not tied to the first caller: a player that gives up must not
			// fail the transcoder waiting on the same probe.
			pctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
			defer cancel()
			e.res, e.err = t.probe(pctx, src)
			e.at = time.Now()
			close(e.done)
		}()
	}
	t.probeMu.Unlock()
	select {
	case <-e.done:
		return e.res, e.err
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// probeKey identifies a source without its signature: the same file signed
// twice (a new page load) shares the cached probe.
func probeKey(src string) string {
	p, q, ok := strings.Cut(src, "?")
	if !ok {
		return src
	}
	v, err := url.ParseQuery(q)
	if err != nil {
		return src
	}
	v.Del("exp")
	v.Del("sig")
	return p + "?" + v.Encode()
}

func (t *Transcoder) probe(ctx context.Context, src string) (*ProbeResult, error) {
	u, err := t.sourceURL(src)
	if err != nil {
		return nil, err
	}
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
			FrameRate   string            `json:"avg_frame_rate"`
			SampleRate  string            `json:"sample_rate"`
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
			Height: s.Height, Channels: s.Channels, Language: trackLanguage(s.CodecType, s.Tags["language"], s.Tags["title"]), Title: s.Tags["title"], Default: s.Disposition["default"] == 1}
		res.Streams = append(res.Streams, ps)
		switch s.CodecType {
		case "video":
			if res.VideoCodec == "" {
				res.VideoCodec = s.CodecName
				num, den, _ := strings.Cut(s.FrameRate, "/")
				a, _ := strconv.ParseFloat(num, 64)
				if b, _ := strconv.ParseFloat(den, 64); b > 0 {
					res.frameRate = a / b
				}
			}
			if s.CodecName == "h264" || s.CodecName == "vp9" || s.CodecName == "av1" || s.CodecName == "vp8" {
				videoOK = true
			}
		case "audio":
			hz, _ := strconv.ParseFloat(s.SampleRate, 64)
			res.sampleRate = max(res.sampleRate, hz)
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

// defaultAudio is the file's own choice of audio track: the first one flagged
// default, else the first (an index among the audio tracks). Chrome, Edge and
// Firefox ignore the flag and play the first track of the file.
func defaultAudio(probe *ProbeResult) int {
	if probe == nil {
		return 0
	}
	n := 0
	for _, s := range probe.Streams {
		if s.Type != "audio" {
			continue
		}
		if s.Default {
			return n
		}
		n++
	}
	return 0
}

// encodeArgs are the ffmpeg arguments from the input to the codecs, shared by
// the progressive MP4 and the HLS outputs.
func (t *Transcoder) encodeArgs(u string, start float64, audio int, probe *ProbeResult, throttle bool) (args []string, copyVideo bool) {
	copyVideo = true
	if probe != nil {
		copyVideo = probe.VideoCopy
	}
	args = []string{"-hide_banner", "-loglevel", "error", "-nostdin"}
	if throttle {
		args = append(args, reconnect...)
	}
	if throttle && t.readRate {
		// Read at twice the playback speed after the first minute: a viewer who
		// stops after ten minutes does not make the server pull the whole film.
		args = append(args, "-readrate", "2", "-readrate_initial_burst", "60")
	}
	if start > 0 {
		if copyVideo {
			// A copied video starts at the keyframe before the point: the sound
			// starts there too. By itself ffmpeg would cut it, and the first
			// seconds (up to ten) were silent.
			args = append(args, "-noaccurate_seek")
			start += keyframeMargin
		}
		args = append(args, "-ss", strconv.FormatFloat(start, 'f', 3, 64))
	}
	if audio < 0 || audio > 64 {
		audio = defaultAudio(probe)
	}
	args = append(args, "-i", u, "-map", "0:v:0", "-map", fmt.Sprintf("0:a:%d?", audio), "-sn", "-dn")
	if copyVideo {
		args = append(args, "-c:v", "copy")
		if probe != nil && probe.VideoCodec == "hevc" {
			// Safari (iPhone, iPad, Mac) only plays HEVC in MP4 tagged hvc1.
			args = append(args, "-tag:v", "hvc1")
		}
	} else {
		args = append(args, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p")
	}
	args = append(args, "-c:a", "aac", "-b:a", "192k", "-ac", "2", "-aac_coder", aacCoder)
	return args, copyVideo
}

// keyframeMargin is added to the point asked for: ffmpeg looks for a keyframe a
// little before it (0.13 s when frames are not in order, and what the sound has
// before zero) and missed the one exactly there, which is what the player asks
// for (see Keyframes).
const keyframeMargin = 0.25

// aacCoder is ffmpeg's quick way of making AAC: at 192 kb/s it sounds the same
// as the one it uses by itself and takes half the CPU, which is most of what a
// film costs when only its sound has to be converted.
const aacCoder = "fast"

// reconnect makes ffmpeg go on from where it was when the source closes the
// connection in the middle: it does so while ffmpeg waits for the viewer.
var reconnect = []string{"-reconnect", "1", "-reconnect_delay_max", "5"}

// ServeHTTP streams fragmented MP4. Query: src (Vision stream path), t (start
// seconds), audio (audio stream index among audio tracks) or lang and orig (the
// language asked for and the title's own; default: the file's default track).
func (t *Transcoder) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	src := q.Get("src")
	u, err := t.sourceURL(src)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	start, _ := strconv.ParseFloat(q.Get("t"), 64)
	audio := -1 // by language, else the file's default track
	if v := q.Get("audio"); v != "" {
		audio, _ = strconv.Atoi(v)
	}
	probe, err := t.Probe(r.Context(), src)
	if err != nil {
		probe = nil
	}
	if audio < 0 {
		audio = PickAudio(probe, q.Get("lang"), q.Get("orig"))
	}
	args, copyVideo := t.encodeArgs(u, start, audio, probe, false)
	slots := t.videoSlots
	if copyVideo {
		slots = t.audioSlots
	}
	if !takeSlot(r.Context(), slots, t.slotWait) {
		http.Error(w, "too many concurrent transcodes", http.StatusTooManyRequests)
		return
	}
	defer func() { <-slots }()
	if probe != nil && probe.Duration > 0 {
		w.Header().Set("X-Vision-Duration", strconv.FormatFloat(probe.Duration, 'f', 3, 64))
	}
	args = append(args, "-f", "mp4", "-movflags", "frag_keyframe+empty_moov+default_base_moof", "pipe:1")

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

// takeSlot takes a place among the running conversions. When all are taken it
// waits a little: on a seek or a change of track, the new request arrives
// before the browser has closed the one it replaces.
func takeSlot(ctx context.Context, slots chan struct{}, wait time.Duration) bool {
	timeout := time.NewTimer(wait)
	defer timeout.Stop()
	select {
	case slots <- struct{}{}:
		return true
	case <-timeout.C:
	case <-ctx.Done():
	}
	return false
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
