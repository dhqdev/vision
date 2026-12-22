package streaming

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// HLS output for Safari. iPhone, iPad and Mac Safari refuse a progressive
// <video> source that does not answer byte ranges, which a live ffmpeg pipe
// cannot do, so for them the transcoder writes an HLS playlist (fragmented MP4
// segments, HEVC tagged hvc1) to a temporary directory and serves its files.
// A session's random id is the capability to read it: Safari fetches the
// playlist and segments by relative URL, without the signed query.

// HLS session limits.
const (
	hlsSegmentSeconds = 4
	hlsIdleTimeout    = 15 * time.Minute // nobody read the playlist: stop and delete
	hlsEvictIdle      = 30 * time.Second // when full, sessions idle this long give way
	hlsReadyTimeout   = 2 * time.Minute  // first segment (a torrent needs peers first)
	hlsDirPrefix      = "vision-hls-"
)

// Errors returned by StartHLS.
var (
	ErrHLSBusy    = errors.New("too many concurrent transcodes")
	ErrHLSTimeout = errors.New("the video did not start in time")
	ErrHLSFailed  = errors.New("ffmpeg could not read this source")
)

var (
	hlsIDRe   = regexp.MustCompile(`^[0-9a-f]{32}$`)
	hlsFileRe = regexp.MustCompile(`^(index\.m3u8|init\.mp4|seg_[0-9]{1,6}\.m4s)$`)
	hlsSegRe  = regexp.MustCompile(`seg_([0-9]+)\.m4s`)
)

type hlsSession struct {
	id     string
	dir    string
	cancel context.CancelFunc
	done   chan struct{} // ffmpeg exited
	stderr strings.Builder

	mu         sync.Mutex
	lastAccess time.Time
	maxSeg     int // highest segment requested
	waitErr    error
}

func (s *hlsSession) touch(seg int) {
	s.mu.Lock()
	s.lastAccess = time.Now()
	if seg > s.maxSeg {
		s.maxSeg = seg
	}
	s.mu.Unlock()
}

func (s *hlsSession) idle() time.Duration {
	s.mu.Lock()
	defer s.mu.Unlock()
	return time.Since(s.lastAccess)
}

func (s *hlsSession) stop() {
	s.cancel()
	<-s.done
	_ = os.RemoveAll(s.dir)
}

type hlsSessions struct {
	mu       sync.Mutex
	max      int
	sessions map[string]*hlsSession
	janitor  sync.Once
}

func (h *hlsSessions) init(max int) {
	h.max = max
	h.sessions = map[string]*hlsSession{}
}

func (h *hlsSessions) get(id string) *hlsSession {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.sessions[id]
}

func (h *hlsSessions) remove(id string) {
	h.mu.Lock()
	s := h.sessions[id]
	delete(h.sessions, id)
	h.mu.Unlock()
	if s != nil {
		s.stop()
	}
}

// reserve makes room for a new session: it stops the session the client is
// replacing (a seek) and, when the server is full, those nobody is watching.
func (h *hlsSessions) reserve(replace string) bool {
	if replace != "" {
		h.remove(replace)
	}
	h.mu.Lock()
	var evict []*hlsSession
	for id, s := range h.sessions {
		if len(h.sessions) < h.max {
			break
		}
		if s.idle() > hlsEvictIdle {
			delete(h.sessions, id)
			evict = append(evict, s)
		}
	}
	ok := len(h.sessions) < h.max
	h.mu.Unlock()
	for _, s := range evict {
		s.stop()
	}
	return ok
}

// sweep stops idle sessions and deletes segments far behind the viewer, so a
// two-hour film does not stay on disk while it plays.
func (h *hlsSessions) sweep() {
	h.mu.Lock()
	var old []*hlsSession
	live := make([]*hlsSession, 0, len(h.sessions))
	for id, s := range h.sessions {
		if s.idle() > hlsIdleTimeout {
			delete(h.sessions, id)
			old = append(old, s)
		} else {
			live = append(live, s)
		}
	}
	h.mu.Unlock()
	for _, s := range old {
		s.stop()
	}
	for _, s := range live {
		s.mu.Lock()
		keepFrom := s.maxSeg - int(10*time.Minute/time.Second)/hlsSegmentSeconds
		s.mu.Unlock()
		if keepFrom <= 0 {
			continue
		}
		files, _ := filepath.Glob(filepath.Join(s.dir, "seg_*.m4s"))
		for _, f := range files {
			if m := hlsSegRe.FindStringSubmatch(filepath.Base(f)); m != nil {
				if n, _ := strconv.Atoi(m[1]); n < keepFrom {
					_ = os.Remove(f)
				}
			}
		}
	}
}

func (h *hlsSessions) startJanitor() {
	h.janitor.Do(func() {
		go func() {
			for range time.Tick(time.Minute) {
				h.sweep()
			}
		}()
	})
}

func (h *hlsSessions) closeAll() {
	h.mu.Lock()
	all := h.sessions
	h.sessions = map[string]*hlsSession{}
	h.mu.Unlock()
	for _, s := range all {
		s.stop()
	}
}

// cleanOldHLSDirs removes directories left by a previous run of the server.
func cleanOldHLSDirs() {
	dirs, _ := filepath.Glob(filepath.Join(os.TempDir(), hlsDirPrefix+"*"))
	for _, d := range dirs {
		_ = os.RemoveAll(d)
	}
}

// HLSStart is what StartHLS returns to the player.
type HLSStart struct {
	ID       string       `json:"id"`
	Playlist string       `json:"playlist"`
	Duration float64      `json:"duration"`
	Start    float64      `json:"start"`
	Mode     string       `json:"mode"` // remux | transcode
	Probe    *ProbeResult `json:"probe,omitempty"`
}

// StartHLS starts ffmpeg for src at start seconds and waits for the first
// segment. A negative audio picks the track by language (want). replace is the
// id of the session this one supersedes (a seek).
func (t *Transcoder) StartHLS(ctx context.Context, src string, start float64, audio int, want AudioWish, replace string) (*HLSStart, error) {
	u, err := t.sourceURL(src)
	if err != nil {
		return nil, err
	}
	if !hlsIDRe.MatchString(replace) {
		replace = ""
	}
	if !t.hls.reserve(replace) {
		return nil, ErrHLSBusy
	}
	probe, err := t.Probe(ctx, src)
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, ErrHLSFailed
	}
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return nil, err
	}
	id := hex.EncodeToString(b)
	dir, err := os.MkdirTemp("", hlsDirPrefix+id[:8]+"-")
	if err != nil {
		return nil, err
	}
	if audio < 0 {
		audio = PickAudio(probe, want.Lang, want.Original)
	}
	args, copyVideo := t.encodeArgs(u, start, audio, probe, true)
	args = append(args,
		"-f", "hls", "-hls_time", strconv.Itoa(hlsSegmentSeconds), "-hls_list_size", "0",
		"-hls_playlist_type", "event", "-hls_segment_type", "fmp4", "-hls_fmp4_init_filename", "init.mp4",
		"-hls_segment_filename", filepath.Join(dir, "seg_%d.m4s"),
		"-hls_flags", "independent_segments+temp_file", filepath.Join(dir, "index.m3u8"))

	sctx, cancel := context.WithCancel(context.Background())
	s := &hlsSession{id: id, dir: dir, cancel: cancel, done: make(chan struct{}), lastAccess: time.Now()}
	cmd := exec.CommandContext(sctx, t.ffmpeg, args...)
	cmd.Stderr = &limitedWriter{w: &s.stderr, n: 4096}
	if err := cmd.Start(); err != nil {
		cancel()
		_ = os.RemoveAll(dir)
		return nil, ErrHLSFailed
	}
	go func() {
		err := cmd.Wait()
		s.mu.Lock()
		s.waitErr = err
		s.mu.Unlock()
		if err != nil && sctx.Err() == nil {
			t.log.Warn("ffmpeg (hls) exited with error", "err", err, "stderr", s.stderr.String())
		}
		close(s.done)
	}()
	t.hls.mu.Lock()
	t.hls.sessions[id] = s
	t.hls.mu.Unlock()
	t.hls.startJanitor()

	if err := waitForPlaylist(ctx, s); err != nil {
		t.hls.remove(id)
		return nil, err
	}
	return &HLSStart{
		ID: id, Playlist: "/api/stream/hls/" + id + "/index.m3u8", Duration: probe.Duration, Start: start,
		Mode: map[bool]string{true: "remux", false: "transcode"}[copyVideo], Probe: probe,
	}, nil
}

// waitForPlaylist returns once the playlist lists a segment (or ffmpeg ended
// having written the whole, short, file).
func waitForPlaylist(ctx context.Context, s *hlsSession) error {
	deadline := time.NewTimer(hlsReadyTimeout)
	defer deadline.Stop()
	tick := time.NewTicker(200 * time.Millisecond)
	defer tick.Stop()
	for {
		if b, err := os.ReadFile(filepath.Join(s.dir, "index.m3u8")); err == nil && strings.Contains(string(b), "#EXTINF") {
			return nil
		}
		select {
		case <-s.done:
			if b, err := os.ReadFile(filepath.Join(s.dir, "index.m3u8")); err == nil && strings.Contains(string(b), "#EXTINF") {
				return nil
			}
			return ErrHLSFailed
		case <-ctx.Done():
			return ctx.Err()
		case <-deadline.C:
			return ErrHLSTimeout
		case <-tick.C:
		}
	}
}

// ServeHLSFile serves a session's playlist, init segment or media segment.
func (t *Transcoder) ServeHLSFile(w http.ResponseWriter, r *http.Request, id, name string) {
	if !hlsIDRe.MatchString(id) || !hlsFileRe.MatchString(name) {
		http.NotFound(w, r)
		return
	}
	s := t.hls.get(id)
	if s == nil {
		http.Error(w, "this playback session ended", http.StatusGone)
		return
	}
	seg := -1
	if m := hlsSegRe.FindStringSubmatch(name); m != nil {
		seg, _ = strconv.Atoi(m[1])
	}
	s.touch(seg)
	path := filepath.Join(s.dir, name)
	w.Header().Set("Cache-Control", "no-store")
	switch {
	case name == "index.m3u8":
		b, err := os.ReadFile(path)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		pl := string(b)
		// Start at the beginning (an EVENT playlist would start near its end).
		pl = strings.Replace(pl, "#EXTM3U\n", "#EXTM3U\n#EXT-X-START:TIME-OFFSET=0,PRECISE=YES\n", 1)
		w.Header().Set("Content-Type", "application/vnd.apple.mpegurl")
		_, _ = w.Write([]byte(pl))
		return
	default:
		w.Header().Set("Content-Type", "video/mp4")
		f, err := os.Open(path)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer f.Close()
		st, err := f.Stat()
		if err != nil {
			http.NotFound(w, r)
			return
		}
		// Segments never change once renamed into place; ServeContent answers
		// the byte ranges Safari asks for.
		http.ServeContent(w, r, name, st.ModTime(), f)
	}
}

// StopHLS ends a session (the player left or seeks elsewhere).
func (t *Transcoder) StopHLS(id string) {
	if hlsIDRe.MatchString(id) {
		t.hls.remove(id)
	}
}

// Close stops every HLS session and deletes its files.
func (t *Transcoder) Close() {
	t.hls.closeAll()
}
