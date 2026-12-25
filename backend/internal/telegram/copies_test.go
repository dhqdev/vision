package telegram

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/mp4join"
	"github.com/dhqdev/vision/backend/internal/store"
)

func source(url string) json.RawMessage {
	return json.RawMessage(fmt.Sprintf(`{"url":%q}`, url))
}

// speaking makes the preparer say the languages written in the link of the
// source ("http://x/pt,en.mkv").
func speaking(t *testing.T, s *Service) {
	s.prepare = func(_ context.Context, f *store.TelegramFile, _ PrepareOptions) (*Prepared, error) {
		var st struct{ URL string }
		_ = json.Unmarshal([]byte(f.Source), &st)
		name := strings.TrimSuffix(st.URL[strings.LastIndex(st.URL, "/")+1:], ".mkv")
		p := inMemory(t, 1920, 1080, 5400, 5400, video)
		p.Audio = strings.Split(name, ",")
		return p, nil
	}
}

func rows(t *testing.T, st *store.Store) []store.TelegramFile {
	t.Helper()
	l, err := st.ListTelegramFiles(context.Background(), nil, 100, 0)
	if err != nil {
		t.Fatal(err)
	}
	return l
}

// A title is archived once for everyone it serves: a second copy is only made
// for a version (the dub, the original audio) the first one does not have, and
// the copy that has both takes the place of the one that has not.
func TestOneCopyForEachVersion(t *testing.T) {
	fc := newFake()
	s, st := newService(t, fc)
	speaking(t, s)
	s.Start()
	ctx := context.Background()
	watch := func(id, version, src string) {
		s.AutoArchive(ctx, Request{ItemType: "movie", ItemID: id, Title: "Filme", Version: version, Original: "en", Source: source(src)}, time.Minute)
	}
	idle := func() {
		t.Helper()
		waitFor(t, "the queue", func() bool {
			return !slices.ContainsFunc(rows(t, st), func(f store.TelegramFile) bool {
				return f.Status == store.TelegramPending || f.Status == store.TelegramSending
			})
		})
	}

	// From a source with both, one copy is enough for whoever watches either.
	watch("tt1", "pt-BR", "http://x/pt,en.mkv")
	idle()
	l := rows(t, st)
	if len(l) != 1 || !slices.Equal(l[0].Audio, []string{"pt", "en"}) || l[0].Original != "en" || !l[0].AllAudio {
		t.Fatalf("rows = %+v", l)
	}
	if u := fc.uploads[0]; u.Caption != "Filme · Português + Inglês" || u.Name != "Filme.mp4" {
		t.Fatalf("uploaded %q, %q", u.Name, u.Caption)
	}
	watch("tt1", "original", "http://x/en.mkv")
	watch("tt1", "pt-BR", "http://x/pt.mkv")
	watch("tt1", "en", "http://x/en.mkv")
	if l := rows(t, st); len(l) != 1 || l[0].Status != store.TelegramDone {
		t.Fatalf("archived again: %+v", l)
	}

	// From one that only has the dub: who watches the original audio from
	// another source gets a copy too...
	watch("tt2", "pt-BR", "http://y/pt.mkv")
	idle()
	watch("tt2", "original", "http://y/pt.mkv") // the same file has nothing else to give
	if n := len(s.Copies(ctx, "movie", "tt2")); n != 1 {
		t.Fatalf("%d copies", n)
	}
	watch("tt2", "original", "http://y/en.mkv")
	idle()
	both := s.Copies(ctx, "movie", "tt2")
	if len(both) != 2 {
		t.Fatalf("copies = %+v", both)
	}
	for _, f := range both {
		if want := map[string]string{"pt": "Filme", "en": "Filme (legendado)"}[f.Audio[0]]; f.Title != want {
			t.Errorf("the copy in %v is called %q, want %q", f.Audio, f.Title, want)
		}
	}
	// ...and one in Spanish, that has all three, replaces them.
	first := both[slices.IndexFunc(both, func(f store.TelegramFile) bool { return f.ContentID == "movie:tt2" })]
	watch("tt2", "es", "http://y/pt,en,es.mkv")
	idle()
	waitFor(t, "the others to go", func() bool { return len(s.Copies(ctx, "movie", "tt2")) == 1 })
	left := s.Copies(ctx, "movie", "tt2")[0]
	if left.ContentID != "movie:tt2" || left.Title != "Filme" || !slices.Equal(left.Audio, []string{"pt", "en", "es"}) {
		t.Fatalf("left = %+v", left)
	}
	fc.mu.Lock()
	defer fc.mu.Unlock()
	if len(fc.deleted) != 2 || !slices.Contains(fc.deleted, first.MessageID) || fc.msgs[left.MessageID] == nil {
		t.Fatalf("deleted %v; stays %d", fc.deleted, left.MessageID)
	}
}

// A copy someone is watching is not taken away.
func TestCopyBeingWatchedStays(t *testing.T) {
	fc := newFake()
	s, st := newService(t, fc)
	speaking(t, s)
	ctx := context.Background()
	add := func(content string, height int, audio ...string) *store.TelegramFile {
		f, _, err := st.QueueTelegramFile(ctx, &store.TelegramFile{ContentID: content, ItemType: "movie", ItemID: "tt1", VideoID: "tt1", Title: content, Source: "{}"})
		if err != nil {
			t.Fatal(err)
		}
		fc.next++
		fc.msgs[fc.next] = video
		if err := st.FinishTelegramFile(ctx, f.ID, store.TelegramUpload{Parts: []store.TelegramPart{{MessageID: fc.next, Size: int64(len(video))}}, Audio: audio, AllAudio: true, Height: height, Width: height * 16 / 9}); err != nil {
			t.Fatal(err)
		}
		return f
	}
	dub := add("movie:tt1", 1080, "pt")
	add("movie:tt1|original", 1080, "pt", "en")
	done := s.reading(dub.ID)
	s.tidy(ctx)
	if n := len(s.Copies(ctx, "movie", "tt1")); n != 2 {
		t.Fatalf("a copy being read went away: %d left", n)
	}
	done()
	s.tidy(ctx) // the player may be between two requests
	if n := len(s.Copies(ctx, "movie", "tt1")); n != 2 {
		t.Fatalf("a copy read a moment ago went away: %d left", n)
	}
	s.mu.Lock()
	s.reads[dub.ID].last = time.Now().Add(-time.Hour)
	s.mu.Unlock()
	s.tidy(ctx)
	if l := s.Copies(ctx, "movie", "tt1"); len(l) != 1 || !slices.Equal(l[0].Audio, []string{"pt", "en"}) {
		t.Fatalf("copies = %+v", l)
	}
	// One in 4K is not replaced by one in 720p, nor the other way around.
	add("movie:tt1|es", 720, "pt", "en", "es")
	s.tidy(ctx)
	if n := len(s.Copies(ctx, "movie", "tt1")); n != 2 {
		t.Fatalf("%d copies, want the better picture and the one with more languages", n)
	}
	if b := (&store.TelegramFile{Height: 1080}); !replaces(&store.TelegramFile{Height: 1080, Audio: []string{"pt", "en"}}, b) || replaces(&store.TelegramFile{Height: 1080, Audio: []string{"pt"}}, b) {
		t.Fatal("a copy in a language not known is replaced by one that has the dub and the original, only")
	}
}

// What fails goes back to the queue when it is watched again: from another
// source at once, from the same one after a while, and not forever.
func TestFailedIsTriedAgain(t *testing.T) {
	defer func(d time.Duration) { retryAfter = d }(retryAfter)
	s, st := newService(t, newFake())
	s.Start()
	ctx := context.Background()
	watch := func(src string) *store.TelegramFile {
		t.Helper()
		s.AutoArchive(ctx, Request{ItemType: "movie", ItemID: "tt1", Title: "Filme", Source: source(src)}, time.Minute)
		waitFor(t, "the queue", func() bool {
			l := rows(t, st)
			return len(l) == 1 && l[0].Status == store.TelegramFailed
		})
		return &rows(t, st)[0]
	}
	if f := watch("http://x/broken1"); f.Tries != 1 {
		t.Fatalf("tries = %d", f.Tries)
	}
	if f := watch("http://x/broken1"); f.Tries != 1 {
		t.Fatalf("the same source right after it failed: %d tries", f.Tries)
	}
	if f := watch("http://x/broken2"); f.Tries != 2 {
		t.Fatalf("another source: %d tries", f.Tries)
	}
	retryAfter = 0
	for want := 3; want <= autoTries; want++ {
		if f := watch("http://x/broken2"); f.Tries != want {
			t.Fatalf("tries = %d, want %d", f.Tries, want)
		}
	}
	if f := watch("http://x/broken3"); f.Tries != autoTries {
		t.Fatalf("still trying: %d", f.Tries)
	}
	// By hand it always goes, and starts counting again.
	if err := s.Retry(ctx, rows(t, st)[0].ID); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "the try by hand", func() bool { f := rows(t, st)[0]; return f.Status == store.TelegramFailed && f.Tries == 1 })
}

func TestSameSource(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want bool
	}{
		{`{"infoHash":"AB","fileIdx":1,"title":"👤 10"}`, `{"infoHash":"ab","fileIdx":1,"title":"👤 12"}`, true},
		{`{"infoHash":"ab","fileIdx":1}`, `{"infoHash":"ab","fileIdx":2}`, false},
		{`{"infoHash":"ab"}`, `{"infoHash":"ab","fileIdx":0}`, false},
		{`{"url":"http://x/1","name":"a"}`, `{"url":"http://x/1","name":"b"}`, true},
		{`{"url":"http://x/1"}`, `{"url":"http://x/2"}`, false},
		{`{"url":"http://x/1"}`, `{"infoHash":"ab"}`, false},
		{`{"ytId":"a"}`, `{"ytId":"b"}`, false},
	} {
		if got := sameSource(c.a, json.RawMessage(c.b)); got != c.want {
			t.Errorf("%s and %s: %v", c.a, c.b, got)
		}
	}
}

// The copies sent before the language was kept learn it by themselves.
func TestOldCopiesLearnTheirLanguage(t *testing.T) {
	s, st := newService(t, newFake())
	ctx := context.Background()
	for i, id := range []string{"tt1", "tt2"} {
		f, _, _ := st.QueueTelegramFile(ctx, &store.TelegramFile{ContentID: "movie:" + id, ItemType: "movie", ItemID: id, VideoID: id, Title: id, Source: "{}"})
		_ = st.FinishTelegramFile(ctx, f.ID, store.TelegramUpload{Parts: []store.TelegramPart{{MessageID: int64(i + 1), Size: 10}}, Height: 1080})
	}
	var asked atomic.Int32
	s.SetLinguist(func(_ context.Context, f *store.TelegramFile) ([]string, error) {
		asked.Add(1)
		if f.ItemID == "tt2" {
			return nil, errors.New("nobody has this torrent any more")
		}
		return []string{"pt"}, nil
	})
	s.Start()
	waitFor(t, "the languages", func() bool { return asked.Load() == 2 })
	waitFor(t, "the row", func() bool { return s.Copies(ctx, "movie", "tt1")[0].AudioTrack("pt-BR") == 0 })
	// The one not found is looked for again on the next starts, a few times.
	for range 4 {
		s.Close()
		s.Start()
		time.Sleep(30 * time.Millisecond)
	}
	waitFor(t, "the last try", func() bool { return asked.Load() >= 1+learnTries })
	time.Sleep(30 * time.Millisecond)
	if n := asked.Load(); n != 1+learnTries {
		t.Fatalf("asked %d times", n)
	}
	// Watched again dubbed from the same source as before: that old copy only
	// has the first track, so a whole one is made.
	s.AutoArchive(ctx, Request{ItemType: "movie", ItemID: "tt1", Title: "Filme", Version: "original", Source: json.RawMessage(`{}`)}, time.Minute)
	if l, _ := st.TelegramCopies(ctx, "movie", "tt1"); len(l) != 2 {
		t.Fatalf("copies = %+v", l)
	}
}

// twoLanguages is a video as the archive sends it: a big room for the index
// that was not needed, the dub first, the original audio after it.
func twoLanguages(t *testing.T) []byte {
	t.Helper()
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	f := filepath.Join(t.TempDir(), "two.mp4")
	if out, err := exec.Command("ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=24", "-f", "lavfi", "-i", "sine=f=900", "-f", "lavfi", "-i", "sine=f=300", "-t", "10",
		"-map", "0:v", "-map", "1:a", "-map", "2:a", "-c:v", "libx264", "-preset", "ultrafast", "-g", "24", "-c:a", "aac", "-metadata:s:a:0", "language=por", "-metadata:s:a:1", "language=eng",
		"-disposition:a:0", "default", "-disposition:a:1", "0", "-moov_size", "3000000", "-y", f).CombinedOutput(); err != nil {
		t.Fatalf("%v %s", err, out)
	}
	b, err := os.ReadFile(f)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// One message, one file, and it plays dubbed or in the original audio as it
// is asked, starting without the padding left for the index.
func TestPlaysEachLanguage(t *testing.T) {
	data := twoLanguages(t)
	fc := newFake()
	s, st := newService(t, fc)
	s.prepare = func(context.Context, *store.TelegramFile, PrepareOptions) (*Prepared, error) {
		p := inMemory(t, 320, 240, 10, 10, data)
		p.Audio = []string{"pt", "en"}
		return p, nil
	}
	s.Start()
	ctx := context.Background()
	f, _, _ := s.Enqueue(ctx, Request{ItemType: "movie", ItemID: "tt1", Title: "Filme", Source: source("http://x")})
	waitFor(t, "upload", func() bool { return statusOf(st, f.ID) == store.TelegramDone })
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { s.ServeFile(w, r, f.ID) }))
	defer srv.Close()
	get := func(query string) []byte {
		t.Helper()
		resp, err := http.Get(srv.URL + query)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		b, err := io.ReadAll(resp.Body)
		if err != nil || resp.StatusCode != 200 || resp.ContentLength != int64(len(b)) {
			t.Fatalf("%s: %d, %d bytes, %v", query, resp.StatusCode, len(b), err)
		}
		return b
	}
	langs := func(b []byte) string {
		t.Helper()
		file := filepath.Join(t.TempDir(), "got.mp4")
		_ = os.WriteFile(file, b, 0o600)
		out, err := exec.Command("ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream_tags=language", "-of", "csv=p=0", file).Output()
		if err != nil {
			t.Fatal(err)
		}
		return strings.Join(strings.Fields(string(out)), " ")
	}
	dub, own := get(""), get("?audio=1")
	if len(dub) > len(data)-2_900_000 || len(own) != len(dub) {
		t.Fatalf("%d bytes were sent; plays %d and %d", len(data), len(dub), len(own))
	}
	if a, b := langs(dub), langs(own); a != "por eng" || b != "eng por" {
		t.Fatalf("audio %q and %q", a, b)
	}
	if b := get("?audio=7"); !bytes.Equal(b, dub) {
		t.Fatal("a track that is not there should play the first one")
	}
	// Deleted from the channel by hand, with the index still here: the player
	// is cut, and from then on it is not offered until it is sent again.
	fc.mu.Lock()
	clear(fc.msgs)
	fc.block = make(chan struct{}) // the new upload waits
	fc.mu.Unlock()
	if resp, err := http.Get(srv.URL); err == nil {
		_, err = io.ReadAll(resp.Body)
		resp.Body.Close()
		if err == nil {
			t.Fatal("the whole video came from nowhere")
		}
	}
	waitFor(t, "the loss to be noticed", func() bool { return len(s.Copies(ctx, "movie", "tt1")) == 0 })
	if resp, _ := http.Get(srv.URL); resp.StatusCode != 404 {
		t.Fatalf("status %d", resp.StatusCode)
	}
	close(fc.block)
	waitFor(t, "sent again", func() bool { return len(s.Copies(ctx, "movie", "tt1")) == 1 })
	if b := get(""); !bytes.Equal(b, dub) {
		t.Fatal("the video sent again is another one")
	}
}

// The headers in memory are few and go away by themselves.
func TestLayoutCacheIsLimited(t *testing.T) {
	var c layoutCache
	big := func() *mp4join.Layout { return &mp4join.Layout{Header: make([]byte, 20<<20)} }
	parts := func(id int64) []store.TelegramPart { return []store.TelegramPart{{MessageID: id}} }
	for id := range int64(4) {
		c.put(layoutKey(id, parts(id), 0), big())
		c.m[layoutKey(id, parts(id), 0)].used = time.Now().Add(time.Duration(id-10) * time.Minute)
	}
	if len(c.m) != 2 || c.m[layoutKey(3, parts(3), 0)] == nil || c.m[layoutKey(2, parts(2), 0)] == nil {
		t.Fatalf("%d headers of 20 MB kept", len(c.m))
	}
	// One that is not an MP4 is asked about once; a failure of the network is not kept.
	n := 0
	for range 2 {
		_, err := c.get(context.Background(), "9:1", func() (*mp4join.Layout, error) { n++; return nil, mp4join.ErrFormat })
		if !errors.Is(err, mp4join.ErrFormat) {
			t.Fatal(err)
		}
		_, _ = c.get(context.Background(), "9:2", func() (*mp4join.Layout, error) { n += 10; return nil, io.ErrUnexpectedEOF })
	}
	if n != 21 {
		t.Fatalf("built %d", n)
	}
	c.drop(3)
	if c.m[layoutKey(3, parts(3), 0)] != nil || c.m[layoutKey(2, parts(2), 0)] == nil {
		t.Fatal("drop took the wrong one")
	}
	for _, e := range c.m {
		e.used = time.Now().Add(-layoutsIdle - time.Minute)
	}
	if c.trim(); len(c.m) != 0 {
		t.Fatalf("%d headers nobody uses", len(c.m))
	}
}

// Pieces come from Telegram a few at a time and are written in order; what the
// player did not ask for is not written.
func TestReadsInOrder(t *testing.T) {
	data := make([]byte, 9*chunk+123)
	for i := range data {
		data[i] = byte(i * 7 / 1000)
	}
	var now, most, asked atomic.Int32
	get := func(ctx context.Context, at int64) ([]byte, error) {
		asked.Add(1)
		most.Store(max(most.Load(), now.Add(1)))
		defer now.Add(-1)
		time.Sleep(time.Duration(10-at/chunk) * time.Millisecond) // the first ones take longer
		return data[at:min(at+chunk, int64(len(data)))], nil
	}
	for _, r := range [][2]int64{{0, int64(len(data))}, {10, 20}, {chunk - 5, 10}, {3*chunk + 7, 4 * chunk}, {int64(len(data)) - 5, 5}} {
		var out bytes.Buffer
		if err := inOrder(context.Background(), r[0], r[1], &out, get); err != nil || !bytes.Equal(out.Bytes(), data[r[0]:r[0]+r[1]]) {
			t.Fatalf("%v: %d bytes, %v", r, out.Len(), err)
		}
	}
	if n := most.Load(); n < 2 || n > readAhead {
		t.Fatalf("%d at a time", n)
	}
	// A player that asks for a little gets one piece, no more.
	asked.Store(0)
	if err := inOrder(context.Background(), 5, 100, io.Discard, get); err != nil || asked.Load() != 1 {
		t.Fatalf("%d pieces for 100 bytes, %v", asked.Load(), err)
	}
	broken := errors.New("broken")
	err := inOrder(context.Background(), 0, int64(len(data)), io.Discard, func(ctx context.Context, at int64) ([]byte, error) {
		if at == 3*chunk {
			return nil, broken
		}
		return get(ctx, at)
	})
	if !errors.Is(err, broken) {
		t.Fatal(err)
	}
	if err := inOrder(context.Background(), int64(len(data))-5, 50, io.Discard, get); !errors.Is(err, io.ErrUnexpectedEOF) {
		t.Fatalf("past the end: %v", err)
	}
}

// The header of a film is read in few requests: the blocks side by side go in
// one, and none is read twice.
func TestRemoteFileReadsTogether(t *testing.T) {
	data := make([]byte, 6*chunk+99)
	for i := range data {
		data[i] = byte(i * 13 / 700)
	}
	var reads []string
	r := &remoteFile{ctx: context.Background(), size: int64(len(data)), read: func(_ context.Context, _, off, n int64, w io.Writer) error {
		reads = append(reads, fmt.Sprintf("%g+%g", float64(off)/chunk, float64((n+chunk-1)/chunk)))
		_, err := w.Write(data[off : off+n])
		return err
	}}
	check := func(off, n int) {
		t.Helper()
		b := make([]byte, n)
		got, err := r.ReadAt(b, int64(off))
		if err != nil && !(errors.Is(err, io.EOF) && off+n > len(data)) || !bytes.Equal(b[:got], data[off:min(off+n, len(data))]) {
			t.Fatalf("%d+%d: %d bytes, %v", off, n, got, err)
		}
	}
	check(0, 16)
	check(2*chunk+5, 100)
	check(8, 5*chunk) // 1, then 3 to 5
	check(len(data)-10, 50)
	check(0, len(data))
	if want := "0+1 2+1 1+1 3+3 6+1"; strings.Join(reads, " ") != want {
		t.Fatalf("reads = %v, want %s", reads, want)
	}
}
