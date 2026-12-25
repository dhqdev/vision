package streaming

import (
	"context"
	"io"
	"slices"
	"sync/atomic"
	"time"
)

// Who is reading a torrent decides how much memory its pieces may take, and
// where the archive (the copy that goes to Telegram) reads: right behind or a
// little ahead of who is watching, so each piece is downloaded once and serves
// both. Going at its own speed it would get far ahead, and what it read would
// have left the memory by the time the viewer got there: everything twice.

// Values of the "archive" option of a stream link: the archive is reading,
// and it follows who watches the same file or goes on by itself.
const (
	archiveFollow = "follow"
	archiveAlone  = "alone"
)

// previewNear is a value of the "preview" option: only what is in memory (the
// answer is 409 otherwise). Any other value reads as usual, a little at a time.
const previewNear = "near"

var (
	// followAhead is how far ahead of the viewer the archive may be.
	followAhead int64 = 48 << 20
	// followJump: the start of a request is served at once, wherever it is
	// (the index of an MP4 may be at the end of the file).
	followJump int64 = 8 << 20
	// Each followStep bytes wait for the viewer once, for followWait at most
	// (600 KB per second). It must not take forever: Telegram forgets the
	// pieces of a message that takes too long to be complete ("from several
	// minutes to several hours"); at this speed the biggest takes 57 minutes.
	followStep int64 = 4 << 20
	followWait       = 6800 * time.Millisecond
)

// viewerRest: who has read nothing for this long is not watching now (paused,
// or gone). Players that ask for the film in short stretches, or that fill
// their buffer and rest, take much less than this between two reads.
var viewerRest = 90 * time.Second

// viewer is a player (or the conversion made for one) reading a file.
type viewer struct {
	file int // in the torrent
	pos  atomic.Int64
	last atomic.Int64 // when it read, in Unix nanoseconds
	gone bool         // the request ended (guarded by TorrentEngine.mu)
}

func (v *viewer) at(pos int64) {
	v.pos.Store(pos)
	v.last.Store(time.Now().UnixNano())
}

func (v *viewer) resting(now time.Time) bool {
	return now.Sub(time.Unix(0, v.last.Load())) > viewerRest
}

// watch adds a viewer of the file; the memory grows at once.
func (e *TorrentEngine) watch(ih string, file int) *viewer {
	v := &viewer{file: file}
	v.at(0)
	e.mu.Lock()
	defer e.mu.Unlock()
	if en, ok := e.entries[ih]; ok {
		en.viewers = append(en.viewers, v)
	}
	e.countWatchedLocked()
	return v
}

func (e *TorrentEngine) unwatch(v *viewer) {
	e.mu.Lock()
	defer e.mu.Unlock()
	v.gone = true
}

// countWatchedLocked tells the memory how many torrents are being watched. A
// viewer whose request ended still counts for a while: many players ask for
// the film in short stretches.
func (e *TorrentEngine) countWatchedLocked() {
	now, n := time.Now(), 0
	for _, en := range e.entries {
		en.viewers = slices.DeleteFunc(en.viewers, func(v *viewer) bool { return v.gone && v.resting(now) })
		if len(en.viewers) > 0 {
			n++
		}
	}
	e.mem.setWatched(n)
}

// ahead is how far pos is from the closest viewer behind it (0: nobody is
// watching behind it).
func (e *TorrentEngine) ahead(ih string, file int, pos int64) int64 {
	e.mu.Lock()
	defer e.mu.Unlock()
	en, ok := e.entries[ih]
	if !ok {
		return 0
	}
	now, near := time.Now(), int64(-1)
	for _, v := range en.viewers {
		if p := v.pos.Load(); v.file == file && p <= pos && !v.resting(now) {
			near = max(near, p)
		}
	}
	if near < 0 {
		return 0
	}
	return pos - near
}

// follow holds the archive while it is too far ahead of who is watching.
func (e *TorrentEngine) follow(ctx context.Context, ih string, file int, pos int64) {
	tick := time.NewTicker(min(followWait/40, 200*time.Millisecond))
	defer tick.Stop()
	for end := time.Now().Add(followWait); time.Now().Before(end) && e.ahead(ih, file, pos) > followAhead; {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

// torrentReader is the file as one request reads it.
type torrentReader struct {
	io.ReadSeeker
	pos    int64
	reads  int
	touch  func()          // tells the engine it is in use
	viewer *viewer         // who is watching, if it is a player
	follow func(pos int64) // waits for who is watching, if it is the archive
	next   int64           // where it waits next
}

func (r *torrentReader) Read(p []byte) (int, error) {
	if r.follow != nil && r.pos >= r.next {
		r.follow(r.pos)
		r.next = r.pos + followStep
	}
	n, err := r.ReadSeeker.Read(p)
	r.pos += int64(n)
	if r.viewer != nil {
		r.viewer.at(r.pos)
	}
	if r.reads++; r.reads%64 == 0 {
		r.touch()
	}
	return n, err
}

func (r *torrentReader) Seek(off int64, whence int) (int64, error) {
	pos, err := r.ReadSeeker.Seek(off, whence)
	if err == nil {
		r.pos, r.next = pos, pos+followJump
	}
	return pos, err
}
