package streaming

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// HLS output for Safari. iPhone, iPad and Mac Safari refuse a progressive
// <video> source that does not answer byte ranges, which a live ffmpeg pipe
// cannot do, so for them the transcoder makes an HLS playlist (fragmented MP4
// segments, HEVC tagged hvc1), kept in memory (see hlsmem.go), and serves it.
// A session's random id is the capability to read it: Safari fetches the
// playlist and segments by relative URL, without the signed query.

// HLS session limits.
const (
	hlsSegmentSeconds = 4
	hlsIdleTimeout    = 15 * time.Minute // nobody read the playlist: stop and free
	hlsEvictIdle      = 30 * time.Second // when full, sessions idle this long give way
	hlsReadyTimeout   = 2 * time.Minute  // first segment (a torrent needs peers first)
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
	proc   *os.Process
	cancel context.CancelFunc
	done   chan struct{} // ffmpeg exited
	stderr strings.Builder

	mu         sync.Mutex
	lastAccess time.Time
	files      map[string]*ramFile
	ready      chan struct{} // closed (and nil) once the playlist has a segment
	arrived    chan struct{} // closed (and replaced) when a file arrives
	at         int           // last segment the viewer asked for
	made       int           // last segment ffmpeg made (-1: none)
	first      int           // oldest segment still in memory
	paused     bool          // ffmpeg is waiting for the viewer
	ended      bool
}

func (s *hlsSession) touch(seg int) {
	s.mu.Lock()
	s.lastAccess = time.Now()
	if seg >= 0 {
		s.at = seg
		s.balanceLocked()
	}
	s.mu.Unlock()
}

func (s *hlsSession) idle() time.Duration {
	s.mu.Lock()
	defer s.mu.Unlock()
	return time.Since(s.lastAccess)
}

func (s *hlsSession) stop() {
	s.cancel() // kills ffmpeg, paused or not
	<-s.done
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ended = true
	for _, f := range s.files {
		f.free()
	}
	s.files = nil
}

type hlsSessions struct {
	mu       sync.Mutex
	max      int
	sessions map[string]*hlsSession
	janitor  sync.Once
	sink     hlsSink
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

// sweep stops idle sessions.
func (h *hlsSessions) sweep() {
	h.mu.Lock()
	var old []*hlsSession
	for id, s := range h.sessions {
		if s.idle() > hlsIdleTimeout {
			delete(h.sessions, id)
			old = append(old, s)
		}
	}
	h.mu.Unlock()
	for _, s := range old {
		s.stop()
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
	h.sink.close()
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
	base, err := t.hls.sink.url(&t.hls, id)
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
		"-hls_segment_filename", base+"seg_%d.m4s",
		"-hls_flags", "independent_segments", "-method", "PUT", base+"index.m3u8")

	sctx, cancel := context.WithCancel(context.Background())
	s := &hlsSession{id: id, cancel: cancel, done: make(chan struct{}), lastAccess: time.Now(),
		files: map[string]*ramFile{}, arrived: make(chan struct{}), ready: make(chan struct{}), made: -1}
	ready := s.ready
	cmd := exec.CommandContext(sctx, t.ffmpeg, args...)
	cmd.Stderr = &limitedWriter{w: &s.stderr, n: 4096}
	// Listed before ffmpeg starts: its first files find the session.
	t.hls.mu.Lock()
	t.hls.sessions[id] = s
	t.hls.mu.Unlock()
	if err := cmd.Start(); err != nil {
		close(s.done)
		t.hls.remove(id)
		return nil, ErrHLSFailed
	}
	s.mu.Lock()
	s.proc = cmd.Process
	s.mu.Unlock()
	go func() {
		err := cmd.Wait()
		if err != nil && sctx.Err() == nil {
			t.log.Warn("ffmpeg (hls) exited with error", "err", err, "stderr", s.stderr.String())
		}
		close(s.done)
	}()
	t.hls.startJanitor()

	if err := waitForPlaylist(ctx, s, ready); err != nil {
		t.hls.remove(id)
		return nil, err
	}
	return &HLSStart{
		ID: id, Playlist: "/api/stream/hls/" + id + "/index.m3u8", Duration: probe.Duration, Start: start,
		Mode: map[bool]string{true: "remux", false: "transcode"}[copyVideo], Probe: probe,
	}, nil
}

// waitForPlaylist returns once the playlist lists a segment.
func waitForPlaylist(ctx context.Context, s *hlsSession, ready <-chan struct{}) error {
	deadline := time.NewTimer(hlsReadyTimeout)
	defer deadline.Stop()
	select {
	case <-ready:
		return nil
	case <-s.done:
	case <-ctx.Done():
		return ctx.Err()
	case <-deadline.C:
		return ErrHLSTimeout
	}
	// ffmpeg ended: a short film may be whole, its last file just arriving.
	select {
	case <-ready:
		return nil
	case <-time.After(time.Second):
		return ErrHLSFailed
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
	s.touch(segNumber(name))
	w.Header().Set("Cache-Control", "no-store")
	f := s.waitFile(r.Context(), name)
	if f == nil {
		http.NotFound(w, r)
		return
	}
	if name == "index.m3u8" {
		pl := f.text()
		// Start at the beginning (an EVENT playlist would start near its end).
		// The comment tells the player how far back it can go in this session.
		pl = strings.Replace(pl, "#EXTM3U\n", fmt.Sprintf("#EXTM3U\n#VISION-FROM:%.3f\n#EXT-X-START:TIME-OFFSET=0,PRECISE=YES\n", s.firstSecond(pl)), 1)
		w.Header().Set("Content-Type", "application/vnd.apple.mpegurl")
		_, _ = w.Write([]byte(pl))
		return
	}
	// Segments never change; ServeContent answers the byte ranges Safari asks for.
	w.Header().Set("Content-Type", "video/mp4")
	http.ServeContent(w, r, name, f.at, io.NewSectionReader(f, 0, f.size))
}

// StopHLS ends a session (the player left or seeks elsewhere).
func (t *Transcoder) StopHLS(id string) {
	if hlsIDRe.MatchString(id) {
		t.hls.remove(id)
	}
}

// Close stops every HLS session and frees its files.
func (t *Transcoder) Close() {
	t.hls.closeAll()
}
