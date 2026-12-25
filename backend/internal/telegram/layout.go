package telegram

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"sync"
	"time"

	"github.com/dhqdev/vision/backend/internal/mp4join"
	"github.com/dhqdev/vision/backend/internal/store"
)

// O vídeo como o player recebe: um MP4 só, com um cabeçalho montado aqui e o
// resto lido do Telegram como está. É assim que as partes de um filme grande
// viram um vídeo inteiro, que a folga deixada para o índice no envio (alguns
// MB de zeros) não atrasa o começo e que o mesmo arquivo toca dublado ou no
// áudio original. O cabeçalho fica pronto na hora do envio; depois de um
// reinício, sai de ler só o começo de cada mensagem (alguns MB), uma vez.

// Headers kept in memory: a film's takes some 3 MB an hour, one more half for
// each extra audio track. Those nobody plays go away by themselves.
const (
	layoutsMax  = 48 << 20
	layoutsIdle = 30 * time.Minute
)

type layoutEntry struct {
	done chan struct{}
	l    *mp4join.Layout
	err  error
	used time.Time
}

func (e *layoutEntry) ready() bool {
	select {
	case <-e.done:
		return true
	default:
		return false
	}
}

func (e *layoutEntry) size() int64 {
	if !e.ready() || e.l == nil {
		return 0
	}
	return int64(len(e.l.Header))
}

type layoutCache struct {
	mu sync.Mutex
	m  map[string]*layoutEntry
}

// layoutKey names the video as it is in the channel now (sent again, it has
// other messages) with one audio track first.
func layoutKey(id int64, parts []store.TelegramPart, audio int) string {
	var b strings.Builder
	fmt.Fprintf(&b, "%d", id)
	for _, p := range parts {
		fmt.Fprintf(&b, ":%d", p.MessageID)
	}
	if audio > 0 {
		fmt.Fprintf(&b, "#%d", audio)
	}
	return b.String()
}

func (c *layoutCache) put(key string, l *mp4join.Layout) {
	e := &layoutEntry{done: make(chan struct{}), l: l, used: time.Now()}
	close(e.done)
	c.mu.Lock()
	defer c.mu.Unlock()
	c.storeLocked(key, e)
}

func (c *layoutCache) storeLocked(key string, e *layoutEntry) {
	if c.m == nil {
		c.m = map[string]*layoutEntry{}
	}
	c.m[key] = e
	c.trimLocked(key)
}

// trimLocked drops the headers not used for layoutsIdle and, past layoutsMax,
// the least used ones (never keep, the one in use now).
func (c *layoutCache) trimLocked(keep string) {
	var total int64
	for k, e := range c.m {
		if k != keep && e.ready() && time.Since(e.used) > layoutsIdle {
			delete(c.m, k)
			continue
		}
		total += e.size()
	}
	for total > layoutsMax {
		oldest := ""
		for k, e := range c.m {
			if k != keep && e.size() > 0 && (oldest == "" || e.used.Before(c.m[oldest].used)) {
				oldest = k
			}
		}
		if oldest == "" {
			return
		}
		total -= c.m[oldest].size()
		delete(c.m, oldest)
	}
}

// trim is called now and then, so that memory goes back when nobody plays.
func (c *layoutCache) trim() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.trimLocked("")
}

// drop forgets the headers of a video.
func (c *layoutCache) drop(id int64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for k := range c.m {
		if strings.HasPrefix(k, fmt.Sprintf("%d:", id)) {
			delete(c.m, k)
		}
	}
}

// get returns the video, building its header once for everyone who asks. A
// file this server cannot index is remembered as such.
func (c *layoutCache) get(ctx context.Context, key string, build func() (*mp4join.Layout, error)) (*mp4join.Layout, error) {
	c.mu.Lock()
	e := c.m[key]
	if e == nil {
		e = &layoutEntry{done: make(chan struct{}), used: time.Now()}
		c.storeLocked(key, e)
		c.mu.Unlock()
		e.l, e.err = build()
		close(e.done)
		c.mu.Lock()
		if e.err != nil && !errors.Is(e.err, mp4join.ErrFormat) && c.m[key] == e {
			delete(c.m, key) // the next play tries again
		}
		c.trimLocked(key)
		c.mu.Unlock()
		return e.l, e.err
	}
	e.used = time.Now()
	c.mu.Unlock()
	select {
	case <-e.done:
		return e.l, e.err
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// layout is the MP4 of f with one of its audio tracks first (0: as it was
// sent, the dub when there is one). mp4join.ErrFormat: the message has to be
// played as it is.
func (s *Service) layout(ctx context.Context, f *store.TelegramFile, audio int) (*mp4join.Layout, error) {
	parts := f.Pieces()
	l, err := s.layouts.get(ctx, layoutKey(f.ID, parts, 0), func() (*mp4join.Layout, error) {
		// Not tied to one request: whoever is waiting gets it, even if the
		// first player gave up (a seek right at the start).
		bctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Minute)
		defer cancel()
		ps := make([]mp4join.Part, len(parts))
		for i, p := range parts {
			ps[i] = mp4join.Part{R: &remoteFile{ctx: bctx, read: s.cl().Read, msg: p.MessageID, size: p.Size}, Size: p.Size}
		}
		start := time.Now()
		l, err := mp4join.Join(ps)
		if err == nil {
			s.log.Debug("telegram: cabeçalho do vídeo montado", "id", f.ID, "parts", len(parts), "bytes", len(l.Header), "took", time.Since(start).Round(time.Millisecond))
		}
		return l, err
	})
	if err != nil || audio <= 0 {
		return l, err
	}
	return s.layouts.get(ctx, layoutKey(f.ID, parts, audio), func() (*mp4join.Layout, error) { return l.AudioFirst(audio) })
}

// Prewarm gets the header of a video ready before somebody presses play, so
// that it starts at once.
func (s *Service) Prewarm(id int64, audio int) {
	if !s.Active() {
		return
	}
	go func() {
		ctx := context.Background()
		f, err := s.store.GetTelegramFile(ctx, id)
		if err != nil || f.MessageID <= 0 || f.LegacyParts() || f.SizeBytes <= 0 {
			return
		}
		_, _ = s.layout(ctx, f, audio)
	}()
}

// remoteFile reads a file in the channel by blocks (the size Telegram serves
// in one request), keeping the ones read: the header of a part comes in a few
// requests, not one per box.
type remoteFile struct {
	ctx    context.Context
	read   func(ctx context.Context, msgID, offset, length int64, w io.Writer) error
	msg    int64
	size   int64
	blocks map[int64][]byte
}

func (r *remoteFile) ReadAt(p []byte, off int64) (int, error) {
	if off >= r.size {
		return 0, io.EOF
	}
	end := min(off+int64(len(p)), r.size)
	if err := r.fetch(off/chunk, (end+chunk-1)/chunk); err != nil {
		return 0, err
	}
	n := 0
	for pos := off; pos < end; pos = off + int64(n) {
		b := r.blocks[pos/chunk]
		if pos%chunk >= int64(len(b)) {
			return n, io.ErrUnexpectedEOF
		}
		n += copy(p[n:], b[pos%chunk:])
	}
	if n < len(p) {
		return n, io.EOF
	}
	return n, nil
}

// fetch reads the blocks [from, to) not read yet, the ones side by side in one go.
func (r *remoteFile) fetch(from, to int64) error {
	if r.blocks == nil {
		r.blocks = map[int64][]byte{}
	}
	for from < to {
		if r.blocks[from] != nil {
			from++
			continue
		}
		last := from + 1
		for last < to && r.blocks[last] == nil {
			last++
		}
		var buf bytes.Buffer
		start := from * chunk
		if err := r.read(r.ctx, r.msg, start, min(last*chunk, r.size)-start, &buf); err != nil {
			return err
		}
		for b := buf.Bytes(); len(b) > 0; from++ {
			n := min(len(b), chunk)
			r.blocks[from], b = b[:n], b[n:]
		}
		if from != last {
			return io.ErrUnexpectedEOF
		}
	}
	return nil
}
