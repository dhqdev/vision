//go:build linux

package ramfile

import (
	"bytes"
	"context"
	"errors"
	"math/rand"
	"sync"
	"testing"
	"time"
)

func TestChunksWhileWritten(t *testing.T) {
	const head = 700 << 10 // two chunks
	data := make([]byte, 9*Chunk+12345)
	rand.New(rand.NewSource(1)).Read(data)
	f, err := New("test", head)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	started := make(chan struct{})
	go func() {
		w := f.OS()
		for off := head; off < len(data); off += 100_000 {
			if off > 5*Chunk {
				<-started // the rest is only made once a piece was sent
			}
			_, _ = w.WriteAt(data[off:min(off+100_000, len(data))], int64(off))
		}
		_, _ = w.WriteAt(data[:head], 0) // the head, last
		f.Finish(nil)
	}()
	var mu sync.Mutex
	sent := map[int]int{} // piece → total told with it
	got := make([]byte, len(data))
	size, err := f.Chunks(context.Background(), 2, func(_ context.Context, i int, b []byte, total int) error {
		mu.Lock()
		defer mu.Unlock()
		if len(sent) == 0 {
			close(started)
		}
		sent[i] = total
		copy(got[i*Chunk:], b)
		return nil
	})
	if err != nil || size != int64(len(data)) || !bytes.Equal(got, data) {
		t.Fatalf("size %d, %v", size, err)
	}
	// The head is handed over when the file is complete, the rest before.
	if len(sent) != 10 || sent[0] != 10 || sent[1] != 10 || sent[2] != -1 {
		t.Fatalf("pieces and the totals told with them: %v", sent)
	}
	// Only the head is still in memory.
	if held := f.Held(); held > 2*Chunk {
		t.Fatalf("%d KB still in memory", held>>10)
	}
	b := make([]byte, head)
	if _, err := f.ReadAt(b, 0); err != nil || !bytes.Equal(b, data[:head]) {
		t.Fatalf("the head is gone: %v", err)
	}
}

// A file smaller than its head goes whole, at the end.
func TestChunksSmall(t *testing.T) {
	f, err := New("small", 3*Chunk)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	_, _ = f.OS().Write(make([]byte, Chunk+10))
	f.Finish(nil)
	var n int
	size, err := f.Chunks(context.Background(), 1, func(_ context.Context, i int, b []byte, total int) error {
		n += len(b)
		if total != 2 {
			t.Errorf("total %d", total)
		}
		return nil
	})
	if err != nil || size != Chunk+10 || n != Chunk+10 {
		t.Fatalf("%d, %d, %v", size, n, err)
	}
}

func TestChunksFail(t *testing.T) {
	boom := errors.New("boom")
	f, _ := New("fail", Chunk)
	defer f.Close()
	_, _ = f.OS().Write(make([]byte, 5*Chunk))
	if _, err := f.Chunks(context.Background(), 2, func(context.Context, int, []byte, int) error { return boom }); err != boom {
		t.Fatalf("send failed: %v", err)
	}
	g, _ := New("writer", Chunk)
	defer g.Close()
	go func() { time.Sleep(20 * time.Millisecond); g.Finish(boom) }()
	if _, err := g.Chunks(context.Background(), 2, func(context.Context, int, []byte, int) error { return nil }); err != boom {
		t.Fatalf("writer failed: %v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	h, _ := New("cancel", Chunk)
	defer h.Close()
	go func() { time.Sleep(20 * time.Millisecond); cancel() }()
	if _, err := h.Chunks(ctx, 2, func(context.Context, int, []byte, int) error { return nil }); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled: %v", err)
	}
}
