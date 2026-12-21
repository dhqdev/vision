package telegram

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"strings"
	"sync"
	"time"

	"github.com/dhqdev/vision/backend/internal/mp4join"
	"github.com/dhqdev/vision/backend/internal/store"
)

// Vídeo em partes: cada parte é um vídeo no canal, e o app toca as partes
// como um MP4 só. O cabeçalho desse MP4 é montado com o índice (moov) de cada
// parte: na hora do envio ele já fica pronto; depois de um reinício, sai de
// ler só o começo de cada parte no Telegram (alguns MB), uma vez.

// joinedMax is how many joined headers stay in memory (a few MB each).
const joinedMax = 12

type joinedEntry struct {
	done chan struct{}
	l    *mp4join.Layout
	err  error
	used time.Time
}

type joinedCache struct {
	mu sync.Mutex
	m  map[string]*joinedEntry
}

func joinedKey(id int64, parts []store.TelegramPart) string {
	var b strings.Builder
	fmt.Fprintf(&b, "%d", id)
	for _, p := range parts {
		fmt.Fprintf(&b, ":%d", p.MessageID)
	}
	return b.String()
}

func (c *joinedCache) put(key string, l *mp4join.Layout) {
	done := make(chan struct{})
	close(done)
	c.mu.Lock()
	defer c.mu.Unlock()
	c.store(key, &joinedEntry{done: done, l: l, used: time.Now()})
}

// store keeps an entry, dropping the least used past joinedMax (c.mu held).
func (c *joinedCache) store(key string, e *joinedEntry) {
	if c.m == nil {
		c.m = map[string]*joinedEntry{}
	}
	c.m[key] = e
	for len(c.m) > joinedMax {
		oldest := ""
		for k, x := range c.m {
			select {
			case <-x.done:
			default:
				continue // being built
			}
			if oldest == "" || x.used.Before(c.m[oldest].used) {
				oldest = k
			}
		}
		if oldest == "" {
			return
		}
		delete(c.m, oldest)
	}
}

// get returns the joined file, building it once for everyone who asks.
func (c *joinedCache) get(ctx context.Context, key string, build func() (*mp4join.Layout, error)) (*mp4join.Layout, error) {
	c.mu.Lock()
	e := c.m[key]
	if e == nil {
		e = &joinedEntry{done: make(chan struct{}), used: time.Now()}
		c.store(key, e)
		c.mu.Unlock()
		e.l, e.err = build()
		close(e.done)
		if e.err != nil {
			c.mu.Lock()
			if c.m[key] == e {
				delete(c.m, key) // the next play tries again
			}
			c.mu.Unlock()
		}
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

// joinedLayout is the MP4 made of the parts of f.
func (s *Service) joinedLayout(ctx context.Context, f *store.TelegramFile) (*mp4join.Layout, error) {
	parts := f.Pieces()
	return s.joined.get(ctx, joinedKey(f.ID, parts), func() (*mp4join.Layout, error) {
		// Not tied to one request: whoever is waiting gets it, even if the
		// first player gave up (a seek right at the start).
		bctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Minute)
		defer cancel()
		ps := make([]mp4join.Part, len(parts))
		for i, p := range parts {
			ps[i] = mp4join.Part{R: &remoteFile{ctx: bctx, read: s.cl().Read, msg: p.MessageID, size: p.Size}, Size: p.Size}
		}
		l, err := mp4join.Join(ps)
		if err == nil {
			s.log.Info("telegram: partes juntadas para tocar", "id", f.ID, "parts", len(parts))
		}
		return l, err
	})
}

// remoteBlock is how much of a message is read at a time (the size Telegram
// serves in one request).
const remoteBlock = chunk

// remoteFile reads a file in the channel by blocks, keeping the blocks read:
// the header of a part comes in a few requests, not one per box.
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
	if r.blocks == nil {
		r.blocks = map[int64][]byte{}
	}
	n := 0
	for n < len(p) && off+int64(n) < r.size {
		pos := off + int64(n)
		idx := pos / remoteBlock
		b, ok := r.blocks[idx]
		if !ok {
			start := idx * remoteBlock
			var buf bytes.Buffer
			if err := r.read(r.ctx, r.msg, start, min(remoteBlock, r.size-start), &buf); err != nil {
				return n, err
			}
			b = buf.Bytes()
			r.blocks[idx] = b
		}
		rel := pos - idx*remoteBlock
		if rel >= int64(len(b)) {
			return n, io.ErrUnexpectedEOF
		}
		n += copy(p[n:], b[rel:])
	}
	if n < len(p) {
		return n, io.EOF
	}
	return n, nil
}
