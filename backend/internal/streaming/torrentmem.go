package streaming

import (
	"container/list"
	"context"
	"errors"
	"sync"
	"time"

	"github.com/anacrolix/torrent/metainfo"
	"github.com/anacrolix/torrent/storage"
)

// pieceMemory keeps the pieces of every torrent in memory, never on disk. The
// pieces of all torrents share one limit: when a new one does not fit, the
// one nobody has used for the longest time goes (the part of the film already
// watched, first of all). If it is needed again, a viewer going back, it is
// downloaded again.
//
// The limit follows how many torrents are being watched: what is around the
// point where each viewer is, and no more. Without it a film took all the
// memory it was given, only to keep what had been watched already.
//
// The BitTorrent client knows the limit (Capacity) and only asks its peers
// for what fits: the pieces the players are at come before anything else.
type pieceMemory struct {
	budget int64 // never more than this, however many are watching
	// changed is told, from a goroutine of its own, about each piece that was
	// completed or thrown away: the client keeps its own record of what it
	// has and is not told otherwise. Never called with mu held.
	changed func(pieceEvent)

	mu      sync.Mutex
	lru     list.List // *memPiece, least recently used first
	used    int64
	watched int        // torrents somebody is watching
	biggest int64      // longest piece of the open torrents
	pretend pieceEvent // see pretendComplete
	open    map[*memTorrent]bool
	events  []pieceEvent
	wake    chan struct{}
	stop    chan struct{}
	capFunc func() (int64, bool)
}

type pieceEvent struct {
	hash  metainfo.Hash
	piece int
	// completed: every byte arrived and matched the hash. Otherwise the piece
	// was thrown away; partial says it had not been completed yet.
	completed, partial bool
}

type memTorrent struct {
	m      *pieceMemory
	hash   metainfo.Hash
	length int64 // of a piece
	pieces map[int]*memPiece
	closed bool
}

type memPiece struct {
	t        *memTorrent
	index    int
	buf      []byte
	have     []bool // blocks of blockSize received
	missing  int
	complete bool
	written  time.Time
	el       *list.Element
}

// blockSize is what peers send at a time.
const blockSize = 16 << 10

// What the pieces may take: a little for the archive or for a title being
// prepared ahead of the play, and for each torrent being watched its readahead,
// the archive going ahead of it and the last minute and a half of a film in
// good quality (going back must not download it again).
const (
	memoryBase  = 64 << 20
	memoryWatch = 96 << 20
)

// partialRest: a piece still being received is only thrown away after this
// long without a new block, unless there is nothing else to throw away.
var partialRest = 30 * time.Second

var (
	errPieceGone     = errors.New("piece is not in memory any more")
	errTorrentClosed = errors.New("torrent closed")
)

func newPieceMemory(budget int64, changed func(pieceEvent)) *pieceMemory {
	m := &pieceMemory{budget: budget, changed: changed, open: map[*memTorrent]bool{}, wake: make(chan struct{}, 1), stop: make(chan struct{})}
	m.capFunc = func() (int64, bool) {
		m.mu.Lock()
		defer m.mu.Unlock()
		// A quarter stays for what was just watched (going back 10 seconds
		// must not download again).
		return m.limitLocked() * 3 / 4, true
	}
	go m.tell()
	return m
}

// limitLocked is what the pieces may take now. Pieces can be so big (16 MB)
// that the start, the end and what is playing would not fit: at least eight
// always do, and four more for each other torrent being watched.
func (m *pieceMemory) limitLocked() int64 {
	want := max(memoryBase+memoryWatch*int64(m.watched), 4*m.biggest*int64(1+max(m.watched, 1)))
	return max(min(want, m.budget), 8*m.biggest)
}

// Usage returns the memory taken now and the most it may take.
func (m *pieceMemory) Usage() (used, limit int64) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.used, m.limitLocked()
}

// setWatched tells how many torrents are being watched. With fewer than
// before, what no longer fits goes at once.
func (m *pieceMemory) setWatched(n int) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.watched != n {
		m.watched = n
		m.roomLocked(0)
	}
}

// tell delivers the events, in order.
func (m *pieceMemory) tell() {
	for {
		m.mu.Lock()
		events, changed := m.events, m.changed
		m.events = nil
		m.mu.Unlock()
		for _, e := range events {
			changed(e)
		}
		if len(events) > 0 {
			continue
		}
		select {
		case <-m.wake:
		case <-m.stop:
			return
		}
	}
}

func (m *pieceMemory) eventLocked(e pieceEvent) {
	m.events = append(m.events, e)
	select {
	case m.wake <- struct{}{}:
	default:
	}
}

// pretendComplete makes the piece of ev answer that it is complete (see
// TorrentEngine.pieceChanged), or stops it.
func (m *pieceMemory) pretendComplete(ev pieceEvent, on bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.pretend = (pieceEvent{}); on {
		m.pretend = ev
	}
}

// Close stops the events (the torrents free their own pieces when closed).
func (m *pieceMemory) Close() error {
	m.mu.Lock()
	defer m.mu.Unlock()
	select {
	case <-m.stop:
	default:
		close(m.stop)
	}
	return nil
}

// OpenTorrent implements storage.ClientImpl.
func (m *pieceMemory) OpenTorrent(_ context.Context, info *metainfo.Info, hash metainfo.Hash) (storage.TorrentImpl, error) {
	t := &memTorrent{m: m, hash: hash, length: info.PieceLength, pieces: map[int]*memPiece{}}
	m.mu.Lock()
	m.open[t] = true
	m.biggest = max(m.biggest, t.length)
	m.mu.Unlock()
	return storage.TorrentImpl{
		Piece:    func(p metainfo.Piece) storage.PieceImpl { return memPieceRef{t, p.Index(), p.Length()} },
		Close:    t.close,
		Capacity: &m.capFunc,
	}, nil
}

func (t *memTorrent) close() error {
	m := t.m
	m.mu.Lock()
	defer m.mu.Unlock()
	if t.closed {
		return nil
	}
	t.closed = true
	for _, p := range t.pieces {
		m.dropLocked(p)
	}
	delete(m.open, t)
	m.biggest = 0
	for o := range m.open {
		m.biggest = max(m.biggest, o.length)
	}
	return nil
}

func (m *pieceMemory) dropLocked(p *memPiece) {
	m.lru.Remove(p.el)
	delete(p.t.pieces, p.index)
	m.used -= int64(len(p.buf))
	freeRAM(p.buf)
	p.buf = nil
}

// roomLocked throws away pieces until n more bytes fit.
func (m *pieceMemory) roomLocked(n int64) {
	now := time.Now()
	for m.used > 0 && m.used+n > m.limitLocked() {
		victim := m.lru.Front().Value.(*memPiece)
		for el := m.lru.Front(); el != nil; el = el.Next() {
			if p := el.Value.(*memPiece); p.complete || now.Sub(p.written) > partialRest {
				victim = p
				break
			}
		}
		m.eventLocked(pieceEvent{hash: victim.t.hash, piece: victim.index, partial: !victim.complete})
		m.dropLocked(victim)
	}
}

// memPieceRef is a piece as the client sees it, in memory or not.
type memPieceRef struct {
	t      *memTorrent
	index  int
	length int64
}

func (r memPieceRef) WriteAt(b []byte, off int64) (int, error) {
	m := r.t.m
	m.mu.Lock()
	defer m.mu.Unlock()
	if r.t.closed {
		return 0, errTorrentClosed
	}
	p := r.t.pieces[r.index]
	if p == nil {
		m.roomLocked(r.length)
		buf, err := allocRAM(int(r.length))
		if err != nil {
			return 0, err
		}
		blocks := int((r.length + blockSize - 1) / blockSize)
		p = &memPiece{t: r.t, index: r.index, buf: buf, have: make([]bool, blocks), missing: blocks}
		p.el = m.lru.PushBack(p)
		r.t.pieces[r.index] = p
		m.used += r.length
	}
	if p.complete {
		return len(b), nil // already checked: a late copy of a block
	}
	n := copy(p.buf[off:], b)
	p.written = time.Now()
	m.lru.MoveToBack(p.el)
	for i := (off + blockSize - 1) / blockSize; i < int64(len(p.have)); i++ {
		if min((i+1)*blockSize, r.length) > off+int64(n) {
			break
		}
		if !p.have[i] {
			p.have[i] = true
			p.missing--
		}
	}
	return n, nil
}

func (r memPieceRef) ReadAt(b []byte, off int64) (int, error) {
	m := r.t.m
	m.mu.Lock()
	defer m.mu.Unlock()
	p := r.t.pieces[r.index]
	if p == nil {
		if r.t.closed {
			return 0, errTorrentClosed
		}
		return 0, errPieceGone
	}
	end := min(off+int64(len(b)), r.length)
	if p.missing > 0 {
		// Bytes that did not arrive must never pass for zeros: the hash would
		// fail and the client would blame the peer that sent the rest.
		for i := off / blockSize; i*blockSize < end; i++ {
			if !p.have[i] {
				return 0, errPieceGone
			}
		}
	}
	m.lru.MoveToBack(p.el)
	return copy(b, p.buf[off:end]), nil
}

func (r memPieceRef) MarkComplete() error {
	m := r.t.m
	m.mu.Lock()
	defer m.mu.Unlock()
	p := r.t.pieces[r.index]
	if p == nil || p.missing > 0 {
		return errPieceGone
	}
	p.complete, p.have = true, nil
	m.eventLocked(pieceEvent{hash: r.t.hash, piece: r.index, completed: true})
	return nil
}

func (r memPieceRef) MarkNotComplete() error {
	m := r.t.m
	m.mu.Lock()
	defer m.mu.Unlock()
	if p := r.t.pieces[r.index]; p != nil {
		m.dropLocked(p) // it did not match the hash: all of it comes again
	}
	return nil
}

func (r memPieceRef) Completion() storage.Completion {
	m := r.t.m
	m.mu.Lock()
	defer m.mu.Unlock()
	p := r.t.pieces[r.index]
	pretend := m.pretend.partial && m.pretend.piece == r.index && m.pretend.hash == r.t.hash
	return storage.Completion{Ok: true, Complete: pretend || p != nil && p.complete}
}
