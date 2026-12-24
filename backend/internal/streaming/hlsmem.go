package streaming

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// The HLS files of a session live in memory. ffmpeg sends each one with an
// HTTP PUT to a server that only listens on this machine, so nothing of the
// film touches the disk. A session keeps what the viewer is about to watch and
// a little of what was just watched; when enough is ready ffmpeg is paused, and
// it goes on as the viewer advances.

// hlsMemory is how much each session may keep: 2/5 ahead of the viewer, the
// rest behind. The segments of a very heavy film may take more, since a few of
// each side always stay.
var hlsMemory = ramShare(24, 48<<20, 160<<20)

const (
	hlsMinAhead  = 3  // segments always made ahead of the viewer
	hlsMinBehind = 10 // segments kept behind (Safari asks well before playing)
	hlsMaxFile   = 512 << 20
)

// ramFile is a finished file in memory. Reading it after free is an error.
type ramFile struct {
	mu   sync.RWMutex
	buf  []byte
	size int64
	at   time.Time
}

// readRAMFile reads r to the end into memory.
func readRAMFile(r io.Reader) (*ramFile, error) {
	f := &ramFile{at: time.Now()}
	var err error
	if f.buf, err = allocRAM(4 << 20); err != nil {
		return nil, err
	}
	for {
		if f.size == int64(len(f.buf)) {
			if f.size >= hlsMaxFile {
				f.free()
				return nil, errors.New("segment too big")
			}
			bigger, err := allocRAM(2 * len(f.buf))
			if err != nil {
				f.free()
				return nil, err
			}
			copy(bigger, f.buf)
			freeRAM(f.buf)
			f.buf = bigger
		}
		n, err := r.Read(f.buf[f.size:])
		f.size += int64(n)
		if err == io.EOF {
			return f, nil
		}
		if err != nil {
			f.free()
			return nil, err
		}
	}
}

func (f *ramFile) ReadAt(b []byte, off int64) (int, error) {
	f.mu.RLock()
	defer f.mu.RUnlock()
	if f.buf == nil {
		return 0, errPieceGone
	}
	if off >= f.size {
		return 0, io.EOF
	}
	n := copy(b, f.buf[off:f.size])
	if n < len(b) {
		return n, io.EOF
	}
	return n, nil
}

func (f *ramFile) free() {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.buf != nil {
		freeRAM(f.buf)
		f.buf = nil
	}
}

// hlsSink receives the files ffmpeg makes.
type hlsSink struct {
	once sync.Once
	ln   net.Listener
	srv  *http.Server
	err  error
}

// url returns the address of a session's folder, starting the server once.
func (k *hlsSink) url(h *hlsSessions, id string) (string, error) {
	k.once.Do(func() {
		if k.ln, k.err = net.Listen("tcp", "127.0.0.1:0"); k.err != nil {
			return
		}
		k.srv = &http.Server{ReadHeaderTimeout: 10 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id, name, _ := strings.Cut(strings.TrimPrefix(r.URL.Path, "/"), "/")
			s := h.get(id)
			if s == nil || !hlsFileRe.MatchString(name) || r.Method != http.MethodPut {
				http.NotFound(w, r)
				return
			}
			f, err := readRAMFile(r.Body)
			if err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			s.put(name, f)
			w.WriteHeader(http.StatusCreated)
		})}
		go func() { _ = k.srv.Serve(k.ln) }()
	})
	if k.err != nil {
		return "", k.err
	}
	return "http://" + k.ln.Addr().String() + "/" + id + "/", nil
}

func (k *hlsSink) close() {
	k.once.Do(func() { k.err = http.ErrServerClosed })
	if k.srv != nil {
		_ = k.srv.Close()
	}
}

// segNumber is the number of a segment's name (-1: not a segment).
func segNumber(name string) int {
	if m := hlsSegRe.FindStringSubmatch(name); m != nil {
		n, _ := strconv.Atoi(m[1])
		return n
	}
	return -1
}

// put stores a file ffmpeg finished.
func (s *hlsSession) put(name string, f *ramFile) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ended {
		f.free()
		return
	}
	old := s.files[name]
	s.files[name] = f
	close(s.arrived)
	s.arrived = make(chan struct{})
	if old != nil {
		old.free()
	}
	if n := segNumber(name); n > s.made {
		s.made = n
	}
	if name == "index.m3u8" && s.ready != nil {
		// The playlist always comes with its first segment.
		if b := f.text(); strings.Contains(b, "#EXTINF") {
			close(s.ready)
			s.ready = nil
		}
	}
	s.balanceLocked()
}

func (f *ramFile) text() string {
	b := make([]byte, f.size)
	n, _ := f.ReadAt(b, 0)
	return string(b[:n])
}

func (s *hlsSession) file(name string) *ramFile {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.files[name]
}

// hlsArrival is how long a request waits for a file on its way from ffmpeg.
const hlsArrival = 10 * time.Second

// waitFile returns a file, waiting for it when it was not let go yet: ffmpeg
// sends the playlist right after the segment it lists, over another
// connection, and may be heard first.
func (s *hlsSession) waitFile(ctx context.Context, name string) *ramFile {
	limit := time.NewTimer(hlsArrival)
	defer limit.Stop()
	done := s.done
	for {
		s.mu.Lock()
		f, arrived := s.files[name], s.arrived
		gone := s.ended || segNumber(name) >= 0 && segNumber(name) < s.first
		s.mu.Unlock()
		if f != nil || gone {
			return f
		}
		select {
		case <-arrived:
		case <-done:
			// Nothing more will be made, only what is still arriving.
			done = nil
			limit.Reset(time.Second)
		case <-limit.C:
			return nil
		case <-ctx.Done():
			return nil
		}
	}
}

// balanceLocked lets go of the segments far behind the viewer and pauses
// ffmpeg while enough is ready ahead.
func (s *hlsSession) balanceLocked() {
	var ahead, behind int64
	for n := s.at + 1; n <= s.made; n++ {
		if f := s.files[segName(n)]; f != nil {
			ahead += f.size
		}
	}
	for n := s.at; n >= s.first; n-- {
		f := s.files[segName(n)]
		if f == nil {
			continue
		}
		behind += f.size
		if s.at-n >= hlsMinBehind && behind > hlsMemory*3/5 {
			for ; s.first <= n; s.first++ {
				if old := s.files[segName(s.first)]; old != nil {
					delete(s.files, segName(s.first))
					old.free()
				}
			}
			break
		}
	}
	limit := hlsMemory * 2 / 5
	switch full := s.made-s.at >= hlsMinAhead && ahead > limit; {
	case full && !s.paused:
		s.paused = pauseProcess(s.proc, true)
	case s.paused && (s.made-s.at < hlsMinAhead || ahead <= limit*3/4):
		pauseProcess(s.proc, false)
		s.paused = false
	}
}

func segName(n int) string { return "seg_" + strconv.Itoa(n) + ".m4s" }

// firstSecond is where the oldest segment still in memory starts, in seconds
// of the playlist pl.
func (s *hlsSession) firstSecond(pl string) float64 {
	s.mu.Lock()
	first := s.first
	s.mu.Unlock()
	at, n := 0.0, 0
	for line := range strings.Lines(pl) {
		if n >= first {
			break
		}
		if v, ok := strings.CutPrefix(line, "#EXTINF:"); ok {
			d, _ := strconv.ParseFloat(strings.TrimRight(strings.TrimSpace(v), ","), 64)
			at += d
			n++
		}
	}
	return at
}
