// Package ramfile is a file that only exists in memory (memfd on Linux),
// written by another program (ffmpeg) while it is read here. What was read
// goes away at once, so a film of any size passes through a few MB and never
// touches the disk.
//
// The writer goes straight on, except for the first bytes (the head), which it
// fills at the end: an MP4 has its index there, known only when the video is
// complete. So the head is handed over last, and stays readable until Close.
package ramfile

import (
	"context"
	"errors"
	"io"
	"os"
	"sync"
	"time"

	"golang.org/x/sync/errgroup"
)

// Chunk is the size of the pieces handed over by Chunks.
const Chunk = 512 << 10

// ErrUnsupported means this system has no files in memory.
var ErrUnsupported = errors.New("este sistema não tem arquivos em memória (só no Linux)")

// ErrTooBig is what the writer of a file gives when it passed the size agreed
// for it: the same content has to be split in more files.
var ErrTooBig = errors.New("uma parte do vídeo passou do tamanho que o Telegram aceita")

// File is a file in memory.
type File struct {
	f    *os.File
	head int64

	mu    sync.Mutex
	done  chan struct{}
	ended bool
	err   error
	freed int64
}

// New creates a file whose first head bytes (rounded up to whole chunks) are
// written last.
func New(name string, head int64) (*File, error) {
	f, err := create(name)
	if err != nil {
		return nil, err
	}
	return &File{f: f, head: (head + Chunk - 1) / Chunk * Chunk, done: make(chan struct{})}, nil
}

// OS is the file for the program that writes it (exec.Cmd.ExtraFiles).
func (f *File) OS() *os.File { return f.f }

// Size is how much was written so far.
func (f *File) Size() int64 {
	st, err := f.f.Stat()
	if err != nil {
		return 0
	}
	return st.Size()
}

// Finish says the writer is done with the file (err: it failed, and so do
// those waiting for the rest).
func (f *File) Finish(err error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if !f.ended {
		f.ended, f.err = true, err
		close(f.done)
	}
}

// Finished reports whether the file is complete, and why not when it failed.
func (f *File) Finished() (bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.ended, f.err
}

// Waiting is how much was written and not handed over yet, besides the head.
func (f *File) Waiting() int64 {
	size := f.Size()
	f.mu.Lock()
	defer f.mu.Unlock()
	return max(0, size-f.head-f.freed)
}

// ReadAt reads what was written and not freed yet.
func (f *File) ReadAt(b []byte, off int64) (int, error) { return f.f.ReadAt(b, off) }

// Close frees the memory.
func (f *File) Close() error {
	f.Finish(os.ErrClosed)
	return f.f.Close()
}

// Wait blocks until the file has size bytes or is finished, and returns how
// many it has.
func (f *File) Wait(ctx context.Context, size int64) (have int64, done bool, err error) {
	t := time.NewTicker(50 * time.Millisecond)
	defer t.Stop()
	for {
		done, err := f.Finished()
		have := f.Size() // after done: then it is the final size
		if done || have >= size {
			return have, done, err
		}
		select {
		case <-ctx.Done():
			return have, false, ctx.Err()
		case <-f.done:
		case <-t.C:
		}
	}
}

// Chunks hands over the whole file in pieces of Chunk bytes (the last one may
// be shorter), up to threads at a time, as they are written: first what comes
// after the head, then, once the file is finished, the head. Each piece is
// freed after send returns. total is the number of pieces, or -1 while the
// file is still being written. It returns the size of the file.
func (f *File) Chunks(ctx context.Context, threads int, send func(ctx context.Context, index int, b []byte, total int) error) (int64, error) {
	g, gctx := errgroup.WithContext(ctx)
	g.SetLimit(max(1, threads))
	bufs := sync.Pool{New: func() any { b := make([]byte, Chunk); return &b }}
	hand := func(off, n int64, total int) error {
		if err := gctx.Err(); err != nil {
			return err
		}
		buf := bufs.Get().(*[]byte)
		b := (*buf)[:n]
		if _, err := io.ReadFull(io.NewSectionReader(f.f, off, n), b); err != nil {
			return err
		}
		g.Go(func() error {
			defer bufs.Put(buf)
			if err := send(gctx, int(off/Chunk), b, total); err != nil {
				return err
			}
			if off >= f.head {
				free(f.f, off, n)
				f.mu.Lock()
				f.freed += n
				f.mu.Unlock()
			}
			return nil
		})
		return nil
	}
	fail := func(err error) (int64, error) {
		if gerr := g.Wait(); gerr != nil {
			err = gerr // what went wrong first
		}
		return 0, err
	}
	var size int64
	total := -1
	for off := f.head; ; off += Chunk {
		have, done, err := f.Wait(gctx, off+Chunk)
		if err != nil {
			return fail(err)
		}
		if done {
			size, total = have, int((have+Chunk-1)/Chunk)
		}
		if n := min(Chunk, have-off); n > 0 {
			if err := hand(off, n, total); err != nil {
				return fail(err)
			}
		}
		if done && off+Chunk >= have {
			break
		}
	}
	for off := int64(0); off < min(f.head, size); off += Chunk {
		if err := hand(off, min(Chunk, size-off), total); err != nil {
			return fail(err)
		}
	}
	return size, g.Wait()
}
