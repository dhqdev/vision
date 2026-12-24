package streaming

import (
	"bytes"
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"log/slog"
	"math/rand"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/bencode"
	"github.com/anacrolix/torrent/metainfo"
	"github.com/anacrolix/torrent/storage"
)

// localTorrent seeds a random file of size bytes on this machine and returns
// an engine with the given memory that already has it, and the file.
func localTorrent(t *testing.T, size, pieceLen, memory int64) (*TorrentEngine, string, []byte) {
	t.Helper()
	dir := t.TempDir()
	data := make([]byte, size)
	rand.New(rand.NewSource(1)).Read(data)
	if err := os.WriteFile(filepath.Join(dir, "filme.mp4"), data, 0o600); err != nil {
		t.Fatal(err)
	}
	info := metainfo.Info{PieceLength: pieceLen}
	if err := info.BuildFromFilePath(filepath.Join(dir, "filme.mp4")); err != nil {
		t.Fatal(err)
	}
	mi := &metainfo.MetaInfo{InfoBytes: bencode.MustMarshal(info)}
	quiet := slog.New(slog.NewTextHandler(io.Discard, nil))
	sc := torrent.NewDefaultClientConfig()
	sc.DefaultStorage = storage.NewFileOpts(storage.NewFileClientOpts{ClientBaseDir: dir, PieceCompletion: storage.NewMapPieceCompletion()})
	sc.ListenPort, sc.Seed, sc.NoDHT, sc.DisableTrackers, sc.DisableIPv6 = 0, true, true, true, true
	sc.Slogger = quiet
	seeder, err := torrent.NewClient(sc)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { seeder.Close() })
	st, err := seeder.AddTorrent(mi)
	if err != nil {
		t.Fatal(err)
	}
	if err := st.VerifyDataContext(context.Background()); err != nil {
		t.Fatal(err)
	}
	e, err := NewTorrentEngine(TorrentConfig{MetaTimeout: 20 * time.Second, IdleTimeout: time.Minute, Memory: memory, Readahead: 2 << 20}, quiet)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(e.Close)
	ih := mi.HashInfoBytes().HexString()
	go func() { // the peer is known as soon as the engine adds the torrent
		for range 200 {
			e.mu.Lock()
			en := e.entries[ih]
			e.mu.Unlock()
			if en != nil {
				en.t.AddClientPeer(seeder)
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
	}()
	return e, ih, data
}

func (e *TorrentEngine) testServer(t *testing.T, ih string) *httptest.Server {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		e.ServeFile(w, r, ih, 0, 0, 0, nil)
	}))
	t.Cleanup(srv.Close)
	return srv
}

func getRange(ctx context.Context, url string, from, to int) ([]byte, error) {
	req, _ := http.NewRequestWithContext(ctx, "GET", url, nil)
	req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", from, to-1))
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	return io.ReadAll(resp.Body)
}

// A film four times bigger than the memory plays whole, back and forth and
// for several people, with the memory within its limit and nothing on disk.
func TestTorrentStaysInMemory(t *testing.T) {
	const size, budget = 48 << 20, 12 << 20
	work := t.TempDir() // whatever the engine wrote by a relative path or to TMPDIR lands here
	t.Chdir(work)
	t.Setenv("TMPDIR", work)
	e, ih, data := localTorrent(t, size, 512<<10, budget)
	srv := e.testServer(t, ih)
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Second)
	defer cancel()

	var peak int64
	watching := make(chan struct{})
	go func() {
		defer close(watching)
		for ctx.Err() == nil {
			used, _ := e.Memory()
			peak = max(peak, used)
			time.Sleep(2 * time.Millisecond)
		}
	}()

	got, err := getRange(ctx, srv.URL, 0, size)
	if err != nil || sha256.Sum256(got) != sha256.Sum256(data) {
		t.Fatalf("whole film: %d bytes, %v", len(got), err)
	}
	// The start left the memory long ago: going back downloads it again.
	for _, from := range []int{0, 30 << 20, 5 << 20, size - 100, 17<<20 + 12345} {
		to := min(from+3<<20, size)
		if got, err = getRange(ctx, srv.URL, from, to); err != nil || !bytes.Equal(got, data[from:to]) {
			t.Fatalf("range %d-%d: %d bytes, %v", from, to, len(got), err)
		}
	}
	// Three people at different points at once.
	var wg sync.WaitGroup
	errs := make(chan error, 3)
	for i := range 3 {
		wg.Go(func() {
			from := i * 15 << 20
			b, err := getRange(ctx, srv.URL, from, from+15<<20)
			if err != nil || !bytes.Equal(b, data[from:from+15<<20]) {
				errs <- fmt.Errorf("viewer %d: %d bytes, %v", i, len(b), err)
			}
		})
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Error(err)
	}
	cancel()
	<-watching
	if peak > budget || peak < budget/2 {
		t.Errorf("memory peaked at %d MB, the limit is %d MB", peak>>20, budget>>20)
	}
	if left, _ := os.ReadDir(work); len(left) != 0 {
		t.Errorf("written to disk: %v", left)
	}
	e.Remove(ih)
	for range 100 {
		if used, _ := e.Memory(); used == 0 {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("the pieces stayed in memory after the torrent was removed")
}

// Skipping around leaves pieces half received; when the memory is needed they
// go, and coming back to them must work like anywhere else.
func TestTorrentHalfPieces(t *testing.T) {
	const size = 64 << 20
	defer func(d time.Duration) { partialRest = d }(partialRest)
	partialRest = 0
	e, ih, data := localTorrent(t, size, 1<<20, 8<<20)
	var halves atomic.Int64
	e.mem.mu.Lock()
	tell := e.mem.changed
	e.mem.changed = func(ev pieceEvent) {
		if ev.partial {
			halves.Add(1)
		}
		tell(ev)
	}
	e.mem.mu.Unlock()
	srv := e.testServer(t, ih)
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Second)
	defer cancel()
	rnd := rand.New(rand.NewSource(2))
	for i := range 120 {
		from := rnd.Intn(size - 1000)
		to := from + 1 + rnd.Intn(900)
		if i%10 == 0 {
			to = min(from+2<<20, size)
		}
		got, err := getRange(ctx, srv.URL, from, to)
		if err != nil || !bytes.Equal(got, data[from:to]) {
			t.Fatalf("jump %d (%d-%d): %d bytes, %v", i, from, to, len(got), err)
		}
	}
	if halves.Load() == 0 {
		t.Fatal("no half received piece was thrown away: nothing was tested")
	}
	t.Logf("%d half received pieces thrown away", halves.Load())
}

// The client is told a half received piece is gone: blocks count as missing.
func TestPieceMemoryForgets(t *testing.T) {
	e, ih, data := localTorrent(t, 16<<20, 1<<20, 8<<20)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	en, err := e.add(ctx, ih, nil)
	if err != nil {
		t.Fatal(err)
	}
	en.t.DisallowDataDownload()
	ref := func(i int) memPieceRef {
		return en.t.Piece(i).Storage().PieceImpl.(memPieceRef)
	}
	if _, err := ref(3).WriteAt(data[3<<20:3<<20+blockSize], 0); err != nil {
		t.Fatal(err)
	}
	b := make([]byte, blockSize)
	if n, err := ref(3).ReadAt(b, 0); n != blockSize || err != nil || !bytes.Equal(b, data[3<<20:3<<20+blockSize]) {
		t.Fatalf("block = %d, %v", n, err)
	}
	if _, err := ref(3).ReadAt(b, blockSize); err != errPieceGone {
		t.Fatalf("a block that did not arrive read as %v", err)
	}
	if ref(3).MarkComplete() == nil {
		t.Fatal("a piece with missing blocks was taken as complete")
	}
	// Eight more pieces: the half one goes, as it is the oldest.
	for i := 4; i < 12; i++ {
		if _, err := ref(i).WriteAt(data[i<<20:(i+1)<<20], 0); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := ref(3).ReadAt(b, 0); err != errPieceGone {
		t.Fatalf("piece 3 is still there: %v", err)
	}
	if used, limit := e.Memory(); used != 8<<20 || limit != 8<<20 {
		t.Fatalf("memory %d of %d", used, limit)
	}
}

func TestRAMShare(t *testing.T) {
	if n := ramShare(1, 5, 7); n != 7 && n != 5 {
		t.Fatalf("share = %d", n)
	}
	if n := DefaultTorrentMemory(); n < 128<<20 || n > 1<<30 {
		t.Fatalf("default = %d", n)
	}
}
