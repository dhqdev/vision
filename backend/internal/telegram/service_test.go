package telegram

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gotd/td/tg"
	"github.com/gotd/td/tgerr"

	"github.com/dhqdev/vision/backend/internal/mp4join"
	"github.com/dhqdev/vision/backend/internal/ramfile"
	"github.com/dhqdev/vision/backend/internal/store"
)

// fakeClient keeps the "channel" in memory.
type fakeClient struct {
	mu      sync.Mutex
	msgs    map[int64][]byte
	next    int64
	deleted []int64
	block   chan struct{} // when set, Upload waits on it (or on ctx)
	uploads []sentVideo
	failAt  int // when > 0, that upload (1st, 2nd...) fails
	failErr error
}

func newFake() *fakeClient { return &fakeClient{msgs: map[int64][]byte{}, next: 100} }

func (f *fakeClient) Check(context.Context) error { return nil }
func (f *fakeClient) Close()                      {}

func (f *fakeClient) Upload(ctx context.Context, v Video) (Uploaded, error) {
	if f.block != nil {
		select {
		case <-f.block:
		case <-ctx.Done():
			return Uploaded{}, ctx.Err()
		}
	}
	// The same code that talks to Telegram, with a server that keeps the pieces.
	api := &fakeUpload{pieces: map[int][]byte{}}
	file, size, err := uploadFile(ctx, api, v)
	if err != nil {
		return Uploaded{}, err
	}
	b, err := api.assemble(file)
	if err != nil {
		return Uploaded{}, err
	}
	if int64(len(b)) != size {
		return Uploaded{}, fmt.Errorf("size %d, sent %d", size, len(b))
	}
	d, thumb, err := v.Ready(ctx)
	if err != nil {
		return Uploaded{}, err
	}
	v.File = nil
	f.mu.Lock()
	defer f.mu.Unlock()
	f.uploads = append(f.uploads, sentVideo{v, d, string(thumb)})
	if f.failAt > 0 && len(f.uploads) == f.failAt {
		return Uploaded{}, cmp.Or(f.failErr, errors.New("upload refused"))
	}
	f.next++
	f.msgs[f.next] = b
	return Uploaded{MessageID: f.next, Size: size, Duration: d}, nil
}

type sentVideo struct {
	Video
	duration float64
	thumb    string
}

// fakeUpload keeps the pieces of one file as Telegram does.
type fakeUpload struct {
	mu     sync.Mutex
	pieces map[int][]byte
	totals map[int]int // told with each piece (-1: not known yet)
	total  int         // the last one known
	big    bool
	refuse int // when > 0, that many pieces are answered with "not saved"
}

func (u *fakeUpload) save(i int, b []byte) (bool, error) {
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.refuse > 0 {
		u.refuse--
		return false, nil
	}
	if u.pieces[i] != nil {
		return false, fmt.Errorf("piece %d sent twice", i)
	}
	u.pieces[i] = bytes.Clone(b)
	return true, nil
}

func (u *fakeUpload) UploadSaveFilePart(_ context.Context, r *tg.UploadSaveFilePartRequest) (bool, error) {
	return u.save(r.FilePart, r.Bytes)
}

func (u *fakeUpload) UploadSaveBigFilePart(_ context.Context, r *tg.UploadSaveBigFilePartRequest) (bool, error) {
	u.mu.Lock()
	u.big = true
	if u.totals == nil {
		u.totals = map[int]int{}
	}
	u.totals[r.FilePart] = r.FileTotalParts
	if r.FileTotalParts != -1 {
		u.total = r.FileTotalParts
	}
	u.mu.Unlock()
	return u.save(r.FilePart, r.Bytes)
}

func (u *fakeUpload) assemble(file tg.InputFileClass) ([]byte, error) {
	n := 0
	switch f := file.(type) {
	case *tg.InputFileBig:
		if n = f.Parts; !u.big || u.total != n {
			return nil, fmt.Errorf("big file of %d pieces, the server was told %d", n, u.total)
		}
	case *tg.InputFile:
		if n = f.Parts; u.big {
			return nil, errors.New("small file sent as a big one")
		}
	}
	var out []byte
	for i := range n {
		if b := u.pieces[i]; b == nil || i < n-1 && len(b) != chunk {
			return nil, fmt.Errorf("piece %d of %d has %d bytes", i, n, len(b))
		} else {
			out = append(out, b...)
		}
	}
	return out, nil
}

// inMemory is a video ready to go (all of it already made).
func inMemory(t *testing.T, w, h int, d float64, partSeconds float64, parts ...[]byte) *Prepared {
	t.Helper()
	i := 0
	var files []*ramfile.File
	return &Prepared{Count: len(parts), Width: w, Height: h, Duration: d,
		Next: func(context.Context) (*PreparedPart, error) {
			if i == len(parts) {
				return nil, io.EOF
			}
			f, err := ramfile.New("test", 1)
			if err != nil {
				return nil, err
			}
			files = append(files, f)
			if _, err := f.OS().Write(parts[i]); err != nil {
				return nil, err
			}
			f.Finish(nil)
			i++
			return &PreparedPart{File: f, Ready: func(context.Context) (float64, []byte, error) { return partSeconds, []byte("jpg"), nil }}, nil
		},
		Finish: func(context.Context) (*mp4join.Layout, error) { return nil, nil }, // the first play reads the headers from the channel
		Close: func() {
			for _, f := range files {
				_ = f.Close()
			}
		},
	}
}

func (f *fakeClient) Size(_ context.Context, id int64) (int64, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	b, ok := f.msgs[id]
	if !ok {
		return 0, ErrGone
	}
	return int64(len(b)), nil
}

func (f *fakeClient) Read(_ context.Context, id, off, n int64, w io.Writer) error {
	f.mu.Lock()
	b, ok := f.msgs[id]
	f.mu.Unlock()
	if !ok {
		return ErrGone
	}
	_, err := w.Write(b[off : off+n])
	return err
}

func (f *fakeClient) Delete(_ context.Context, id int64) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	delete(f.msgs, id)
	f.deleted = append(f.deleted, id)
	return nil
}

var video = bytes.Repeat([]byte("0123456789"), 1000)

func newService(t *testing.T, fc *fakeClient) (*Service, *store.Store) {
	t.Helper()
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	prepare := func(ctx context.Context, f *store.TelegramFile, o PrepareOptions) (*Prepared, error) {
		if strings.Contains(f.Source, "broken") {
			return nil, errors.New("ffmpeg: no video for token SECRET:TOKEN")
		}
		// "parts:N" in the source: the video comes in N parts.
		n := 1
		if i := strings.Index(f.Source, "parts:"); i >= 0 {
			n, _ = strconv.Atoi(f.Source[i+6 : i+7])
		}
		var parts [][]byte
		size := len(video) / n
		for i := range n {
			parts = append(parts, video[i*size:(i+1)*size])
		}
		return inMemory(t, 1920, 800, 5400, 5400/float64(n), parts...), nil
	}
	cfg := Config{BotToken: "SECRET:TOKEN", ChannelID: "-1001234", MaxBytes: 1 << 20, Configured: true}
	s := New(cfg, st, fc, prepare, slog.New(slog.NewTextHandler(io.Discard, nil)))
	s.pollEvery = 20 * time.Millisecond
	s.watchingNow = func(context.Context) bool { return false }
	s.botAPI = "http://127.0.0.1:1" // no bot in these tests
	off := false
	_, _ = s.Update(context.Background(), SettingsPatch{Bot: &off})
	t.Cleanup(s.Close)
	return s, st
}

func waitFor(t *testing.T, what string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if cond() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for %s", what)
}

func statusOf(st *store.Store, id int64) string {
	f, err := st.GetTelegramFile(context.Background(), id)
	if err != nil {
		return "?"
	}
	return f.Status
}

func TestArchiveAndPlay(t *testing.T) {
	fc := newFake()
	s, st := newService(t, fc)
	s.Start()
	ctx := context.Background()
	f, queued, err := s.Enqueue(ctx, Request{ItemType: "series", ItemID: "tt9", VideoID: "tt9:2:5", Title: "Série", Source: json.RawMessage(`{"infoHash":"abc"}`)})
	if err != nil || !queued {
		t.Fatalf("enqueue = %v %v", queued, err)
	}
	if f.Season != 2 || f.Episode != 5 || f.Category != "Séries" || f.Title != "Série · T2E5" || f.ContentID != "series:tt9:2:5" {
		t.Fatalf("row = %+v", f)
	}
	waitFor(t, "upload", func() bool { return statusOf(st, f.ID) == store.TelegramDone })
	if u := fc.uploads[len(fc.uploads)-1]; u.Width != 1920 || u.Height != 800 || u.Name != "Série T2E5.mp4" || u.thumb != "jpg" {
		t.Fatalf("uploaded = %+v", u)
	}
	if l := s.Copies(ctx, "series", "tt9:2:5"); len(l) != 1 || l[0].MessageID != 101 || l[0].SizeBytes != int64(len(video)) {
		t.Fatalf("copies = %+v", l)
	}

	// Playback with Range.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { s.ServeFile(w, r, f.ID) }))
	defer srv.Close()
	req, _ := http.NewRequest("GET", srv.URL, nil)
	req.Header.Set("Range", "bytes=10-29")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != 206 || string(body) != "01234567890123456789" || resp.Header.Get("Content-Range") != "bytes 10-29/10000" {
		t.Fatalf("range = %d %q %q", resp.StatusCode, body, resp.Header.Get("Content-Range"))
	}
	req.Header.Set("Range", "bytes=-5")
	resp, _ = http.DefaultClient.Do(req)
	body, _ = io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != 206 || string(body) != "56789" {
		t.Fatalf("suffix range = %d %q", resp.StatusCode, body)
	}
	req.Header.Set("Range", "bytes=20000-")
	resp, _ = http.DefaultClient.Do(req)
	resp.Body.Close()
	if resp.StatusCode != 416 {
		t.Fatalf("bad range = %d", resp.StatusCode)
	}
	resp, _ = http.Get(srv.URL)
	body, _ = io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != 200 || len(body) != len(video) || resp.Header.Get("Accept-Ranges") != "bytes" {
		t.Fatalf("full = %d %d", resp.StatusCode, len(body))
	}

	// Deleted from the channel: it goes back to the queue and is sent again.
	_ = fc.Delete(ctx, 101)
	resp, _ = http.Get(srv.URL)
	resp.Body.Close()
	if resp.StatusCode != 404 {
		t.Fatalf("gone = %d", resp.StatusCode)
	}
	waitFor(t, "re-upload", func() bool {
		x, _ := st.GetTelegramFile(ctx, f.ID)
		return x.Status == store.TelegramDone && x.MessageID == 102
	})

	// Turned off: nothing plays from Telegram.
	off := false
	_, _ = s.Update(ctx, SettingsPatch{Enabled: &off})
	resp, _ = http.Get(srv.URL)
	resp.Body.Close()
	if resp.StatusCode != 503 {
		t.Fatalf("off = %d", resp.StatusCode)
	}
	if l := s.Copies(ctx, "series", "tt9:2:5"); len(l) != 0 {
		t.Fatal("offered while off")
	}

	sum, err := s.Summary(ctx)
	if err != nil || sum.Done != 1 || len(sum.Archived) != 1 || sum.Settings.Enabled {
		t.Fatalf("summary = %+v %v", sum, err)
	}
	if err := s.Remove(ctx, f.ID); err != nil {
		t.Fatal(err)
	}
	if fc.deleted[len(fc.deleted)-1] != 102 {
		t.Fatalf("deleted = %v", fc.deleted)
	}
}

func TestFailureIsRedactedAndRetried(t *testing.T) {
	fc := newFake()
	s, st := newService(t, fc)
	s.Start()
	ctx := context.Background()
	f, _, err := s.Enqueue(ctx, Request{ItemType: "movie", ItemID: "tt1", Title: "Quebrado", Source: json.RawMessage(`{"url":"broken"}`)})
	if err != nil {
		t.Fatal(err)
	}
	waitFor(t, "failure", func() bool { return statusOf(st, f.ID) == store.TelegramFailed })
	x, _ := st.GetTelegramFile(ctx, f.ID)
	if strings.Contains(x.Error, "SECRET:TOKEN") || !strings.Contains(x.Error, "<token>") {
		t.Fatalf("error not redacted: %q", x.Error)
	}
	// Failed rows can be queued again with a new source.
	if _, queued, _ := s.Enqueue(ctx, Request{ItemType: "movie", ItemID: "tt1", Title: "Quebrado", Source: json.RawMessage(`{"url":"ok"}`)}); !queued {
		t.Fatal("not queued again")
	}
	waitFor(t, "second try", func() bool { return statusOf(st, f.ID) == store.TelegramDone })
}

func TestSendsWhileSomeoneWatches(t *testing.T) {
	fc := newFake()
	fc.block = make(chan struct{})
	s, st := newService(t, fc)
	s.watchingNow = func(context.Context) bool { return true }
	s.Start()
	ctx := context.Background()
	f, _, _ := s.Enqueue(ctx, Request{ItemType: "movie", ItemID: "tt2", Title: "Filme", Source: json.RawMessage(`{"url":"x"}`)})
	// Someone is watching: the upload starts anyway and is not paused.
	waitFor(t, "sending", func() bool { return statusOf(st, f.ID) == store.TelegramSending })
	time.Sleep(80 * time.Millisecond)
	if statusOf(st, f.ID) != store.TelegramSending {
		t.Fatal("the upload stopped because someone is watching")
	}
	close(fc.block)
	waitFor(t, "sent", func() bool { return statusOf(st, f.ID) == store.TelegramDone })
}

func TestBotMenu(t *testing.T) {
	fc := newFake()
	s, st := newService(t, fc)
	ctx := context.Background()
	f, _, _ := st.QueueTelegramFile(ctx, &store.TelegramFile{ContentID: "movie:tt3", ItemType: "movie", ItemID: "tt3", VideoID: "tt3", Title: "Filme 3", Category: "Filmes", Source: "{}"})
	_ = st.FinishTelegramFile(ctx, f.ID, store.TelegramUpload{Parts: []store.TelegramPart{{MessageID: 55, Size: 10}}, Width: 1, Height: 1, Duration: 1})

	var mu sync.Mutex
	calls := []string{}
	bodies := []map[string]any{}
	sent := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		method := r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		mu.Lock()
		defer mu.Unlock()
		calls = append(calls, method)
		bodies = append(bodies, body)
		if !strings.HasPrefix(r.URL.Path, "/botSECRET:TOKEN/") {
			http.Error(w, "bad token", 401)
			return
		}
		if method == "getUpdates" {
			var res []map[string]any
			switch sent {
			case 0:
				res = []map[string]any{{"update_id": 1, "message": map[string]any{"text": "/start", "chat": map[string]any{"id": 9}}}}
			case 1:
				res = []map[string]any{{"update_id": 2, "callback_query": map[string]any{"id": "q1", "data": "catalogo", "message": map[string]any{"chat": map[string]any{"id": 9}}}}}
			case 2:
				res = []map[string]any{{"update_id": 3, "callback_query": map[string]any{"id": "q2", "data": "cat:0", "message": map[string]any{"chat": map[string]any{"id": 9}}}}}
			case 3:
				res = []map[string]any{{"update_id": 4, "callback_query": map[string]any{"id": "q3", "data": "ver:" + strconv.FormatInt(f.ID, 10), "message": map[string]any{"chat": map[string]any{"id": 9}}}}}
			}
			sent++
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "result": res})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "result": map[string]any{}})
	}))
	defer srv.Close()
	s.botAPI = srv.URL
	on := true
	_, _ = s.Update(ctx, SettingsPatch{Bot: &on})
	s.Start()
	waitFor(t, "forward", func() bool {
		mu.Lock()
		defer mu.Unlock()
		for _, c := range calls {
			if c == "forwardMessage" {
				return true
			}
		}
		return false
	})
	mu.Lock()
	defer mu.Unlock()
	var texts []string
	for i, c := range calls {
		switch c {
		case "sendMessage":
			texts = append(texts, bodies[i]["text"].(string))
		case "forwardMessage":
			if bodies[i]["from_chat_id"] != "-1001234" || bodies[i]["message_id"].(float64) != 55 {
				t.Fatalf("forward = %v", bodies[i])
			}
		}
	}
	if len(texts) != 3 || !strings.Contains(texts[1], "Escolha uma categoria") || !strings.Contains(texts[2], "Filmes") {
		t.Fatalf("menus = %q", texts)
	}
}

func TestParseRangeAndChannel(t *testing.T) {
	for h, want := range map[string][2]int64{"bytes=0-": {0, 99}, "bytes=10-20": {10, 20}, "bytes=-10": {90, 99}, "bytes=50-500": {50, 99}} {
		a, b, ok := parseRange(h, 100)
		if !ok || a != want[0] || b != want[1] {
			t.Errorf("parseRange(%q) = %d %d %v", h, a, b, ok)
		}
	}
	for _, h := range []string{"bytes=100-", "bytes=-0", "bytes=5-1", "items=0-1", "bytes=-"} {
		if _, _, ok := parseRange(h, 100); ok {
			t.Errorf("parseRange(%q) accepted", h)
		}
	}
	if n, err := ChannelForMTProto("-1001987654321"); err != nil || n != 1987654321 {
		t.Fatalf("channel = %d %v", n, err)
	}
	if _, err := ChannelForMTProto("canal"); err == nil {
		t.Fatal("bad channel accepted")
	}
	if got := fileName(`Filme/2: "Volta"?`); strings.ContainsAny(got, `/:"?`) || !strings.HasSuffix(got, ".mp4") || !strings.HasPrefix(got, "Filme") {
		t.Fatalf("fileName = %q", got)
	}
}

func TestAutoArchiveOnPlay(t *testing.T) {
	s, st := newService(t, newFake())
	s.Start()
	ctx := context.Background()
	on := true
	if _, err := s.Update(ctx, SettingsPatch{Enabled: &on}); err != nil {
		t.Fatal(err)
	}
	if !s.Settings().Auto {
		t.Fatal("automatic archiving should be on by default")
	}
	src := json.RawMessage(`{"url":"https://example.com/broken.mp4"}`)
	count := func() int {
		list, err := st.ListTelegramFiles(ctx, nil, 100, 0)
		if err != nil {
			t.Fatal(err)
		}
		return len(list)
	}
	// Live TV is never archived.
	s.AutoArchive(ctx, Request{ItemType: "tv", ItemID: "tv1", Title: "Canal", Source: src}, time.Hour)
	if n := count(); n != 0 {
		t.Fatalf("tv archived: %d rows", n)
	}
	// Under 20 s of the film: not yet.
	s.AutoArchive(ctx, Request{ItemType: "movie", ItemID: "tt1", Title: "Filme", Source: src}, 19*time.Second)
	if n := count(); n != 0 {
		t.Fatalf("queued before 20 s: %d rows", n)
	}
	// At 20 s it goes to the queue.
	s.AutoArchive(ctx, Request{ItemType: "movie", ItemID: "tt1", Title: "Filme", Source: src}, AutoAfter)
	if n := count(); n != 1 {
		t.Fatalf("movie not queued at 20 s: %d rows", n)
	}
	// It fails (broken source) and the next beats leave it alone.
	waitFor(t, "failure", func() bool {
		list, _ := st.ListTelegramFiles(ctx, []string{store.TelegramFailed}, 10, 0)
		return len(list) == 1
	})
	s.AutoArchive(ctx, Request{ItemType: "movie", ItemID: "tt1", Title: "Filme", Source: src}, time.Hour)
	if list, _ := st.ListTelegramFiles(ctx, []string{store.TelegramFailed}, 10, 0); len(list) != 1 {
		t.Fatal("a failed title was queued again by a beat")
	}
	// Turned off in the panel: nothing new is queued.
	off := false
	_, _ = s.Update(ctx, SettingsPatch{Auto: &off})
	s.AutoArchive(ctx, Request{ItemType: "movie", ItemID: "tt2", Title: "Outro", Source: src}, time.Hour)
	if n := count(); n != 1 {
		t.Fatalf("queued with auto off: %d rows", n)
	}
}

// mp4Parts makes a real film in parts (as the preparer does, with ffmpeg):
// each part an MP4 that plays alone.
func mp4Parts(t *testing.T) []string {
	t.Helper()
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	dir := t.TempDir()
	out, err := exec.Command("ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
		"-f", "lavfi", "-i", "testsrc2=size=320x240:rate=24", "-f", "lavfi", "-i", "sine=frequency=300:sample_rate=48000", "-t", "12",
		"-c:v", "libx264", "-preset", "ultrafast", "-g", "24", "-c:a", "aac", "-f", "segment", "-segment_time", "4", "-reset_timestamps", "1",
		"-segment_format", "mp4", "-segment_format_options", "movflags=+faststart", filepath.Join(dir, "parte_%03d.mp4")).CombinedOutput()
	if err != nil {
		t.Fatalf("ffmpeg: %v %s", err, out)
	}
	paths, _ := filepath.Glob(filepath.Join(dir, "parte_*.mp4"))
	if len(paths) < 3 {
		t.Fatalf("parts = %v", paths)
	}
	return paths
}

// A video bigger than one message goes in parts that are videos of their
// own (each plays in the Telegram app), and the app plays them as one MP4.
func TestBigVideoGoesInParts(t *testing.T) {
	paths := mp4Parts(t)
	fc := newFake()
	s, st := newService(t, fc)
	s.prepare = func(ctx context.Context, f *store.TelegramFile, o PrepareOptions) (*Prepared, error) {
		var parts [][]byte
		for _, p := range paths {
			b, _ := os.ReadFile(p)
			parts = append(parts, b)
		}
		return inMemory(t, 320, 240, 12, 4, parts...), nil
	}
	s.Start()
	ctx := context.Background()
	f, _, _ := s.Enqueue(ctx, Request{ItemType: "movie", ItemID: "tt7", Title: "Longo", Source: json.RawMessage(`{"url":"x"}`)})
	waitFor(t, "upload", func() bool { return statusOf(st, f.ID) == store.TelegramDone })
	got, _ := st.GetTelegramFile(ctx, f.ID)
	n := len(paths)
	if len(got.Parts) != n || !got.Joined() || got.LegacyParts() || got.MessageID != got.Parts[0].MessageID || got.Parts[1].Duration != 4 {
		t.Fatalf("row = %+v", got)
	}
	for i, u := range fc.uploads {
		if u.Name != fmt.Sprintf("Longo (parte %d de %d).mp4", i+1, n) || u.Caption != fmt.Sprintf("Longo · parte %d de %d", i+1, n) ||
			u.duration != 4 || u.Width != 320 || u.thumb != "jpg" {
			t.Fatalf("upload %d = %+v", i, u)
		}
	}
	// The app gets one MP4: the same bytes mp4join makes from the local parts.
	var local []mp4join.Part
	for _, p := range paths {
		fh, _ := os.Open(p)
		defer fh.Close()
		info, _ := fh.Stat()
		local = append(local, mp4join.Part{R: fh, Size: info.Size()})
	}
	l, err := mp4join.Join(local)
	if err != nil {
		t.Fatal(err)
	}
	var whole bytes.Buffer
	if err := l.ReadAt(0, l.Size, &whole, func(i int, off, n int64, w io.Writer) error {
		_, err := io.Copy(w, io.NewSectionReader(local[i].R, off, n))
		return err
	}); err != nil {
		t.Fatal(err)
	}
	want := whole.Bytes()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { s.ServeFile(w, r, f.ID) }))
	defer srv.Close()
	cross := int(len(l.Header)) + int(l.Pieces[0].Length) - 10 // crosses parts 1 and 2
	for _, rg := range [][2]int{{0, len(want) - 1}, {cross, cross + 20}, {len(want) - 100, len(want) - 1}} {
		req, _ := http.NewRequest("GET", srv.URL, nil)
		req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", rg[0], rg[1]))
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		if resp.StatusCode != 206 || !bytes.Equal(body, want[rg[0]:rg[1]+1]) || resp.Header.Get("Content-Range") != fmt.Sprintf("bytes %d-%d/%d", rg[0], rg[1], len(want)) {
			t.Fatalf("range %v = %d, %d bytes, %q", rg, resp.StatusCode, len(body), resp.Header.Get("Content-Range"))
		}
	}
	// Removed: every part leaves the channel.
	if err := s.Remove(ctx, f.ID); err != nil {
		t.Fatal(err)
	}
	if len(fc.deleted) != n {
		t.Fatalf("deleted = %v", fc.deleted)
	}
}

func TestPartFailsNothingIsLeft(t *testing.T) {
	fc := newFake()
	fc.failAt = 3
	s, st := newService(t, fc)
	s.Start()
	ctx := context.Background()
	f, _, _ := s.Enqueue(ctx, Request{ItemType: "movie", ItemID: "tt8", Title: "Falha", Source: json.RawMessage(`{"url":"parts:4"}`)})
	waitFor(t, "failure", func() bool { return statusOf(st, f.ID) == store.TelegramFailed })
	// The two parts already sent are taken off the channel.
	fc.mu.Lock()
	defer fc.mu.Unlock()
	if len(fc.msgs) != 0 || len(fc.deleted) != 2 {
		t.Fatalf("left in the channel: %d, deleted %v", len(fc.msgs), fc.deleted)
	}
}

// A video in the old parts (pieces of one MP4, the 2nd a loose file in the
// channel) still plays joined by bytes, and is redone on start.
func TestOldPartsPlayAndAreRedone(t *testing.T) {
	fc := newFake()
	s, st := newService(t, fc)
	ctx := context.Background()
	f, _, _ := s.Enqueue(ctx, Request{ItemType: "movie", ItemID: "tt9", Title: "Antigo", Source: json.RawMessage(`{"url":"x"}`)})
	var parts []store.TelegramPart
	for off := 0; off < len(video); off += 4000 {
		end := min(off+4000, len(video))
		fc.next++
		fc.msgs[fc.next] = video[off:end]
		parts = append(parts, store.TelegramPart{MessageID: fc.next, Size: int64(end - off)})
	}
	if _, err := st.ClaimNextTelegramFile(ctx); err != nil {
		t.Fatal(err)
	}
	if err := st.FinishTelegramFile(ctx, f.ID, store.TelegramUpload{Parts: parts, Width: 1920, Height: 800, Duration: 5400}); err != nil {
		t.Fatal(err)
	}
	old, _ := st.GetTelegramFile(ctx, f.ID)
	if !old.LegacyParts() || old.Joined() {
		t.Fatalf("row = %+v", old)
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { s.ServeFile(w, r, f.ID) }))
	defer srv.Close()
	req, _ := http.NewRequest("GET", srv.URL, nil)
	req.Header.Set("Range", "bytes=3990-4010")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != 206 || !bytes.Equal(body, video[3990:4011]) {
		t.Fatalf("old parts: %d, %q", resp.StatusCode, body)
	}
	// On start it goes back to the queue and is sent again; the old
	// messages leave the channel once the new one is there.
	s.Start()
	waitFor(t, "redo", func() bool {
		g, _ := st.GetTelegramFile(ctx, f.ID)
		return g.Status == store.TelegramDone && !g.LegacyParts()
	})
	fc.mu.Lock()
	defer fc.mu.Unlock()
	if len(fc.deleted) != len(parts) {
		t.Fatalf("deleted = %v", fc.deleted)
	}
}

func TestSlowerWhileSomeoneWatches(t *testing.T) {
	s, _ := newService(t, newFake())
	ten, zero := 10, 0
	_, _ = s.Update(context.Background(), SettingsPatch{LimitMbps: &zero, WatchLimitMbps: &ten})
	s.watchingNow = func(context.Context) bool { return false }
	if l := s.uploadLimit(); l != 0 {
		t.Fatalf("nobody watching: limit %d", l)
	}
	s.mu.Lock()
	s.watchAt = time.Time{}
	s.mu.Unlock()
	s.watchingNow = func(context.Context) bool { return true }
	if l := s.uploadLimit(); l != 10*125_000 {
		t.Fatalf("someone watching: limit %d", l)
	}
	if d := defaultSettings(); d.WatchLimitMbps != 20 {
		t.Fatalf("default watch limit = %d", d.WatchLimitMbps)
	}
}

// A film sent while it is being made, bigger than Telegram's small files: the
// pieces go as they come, without a total, and the start goes last with it.
func TestUploadWhileMade(t *testing.T) {
	data := make([]byte, 15<<20+777)
	for i := range data {
		data[i] = byte(i / 1000)
	}
	f, err := ramfile.New("film", 2*chunk)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	started := make(chan struct{})
	go func() {
		for off := 2 * chunk; off < len(data); off += 1 << 20 {
			if off > 12<<20 {
				<-started // the rest is only made once a piece was sent
			}
			_, _ = f.OS().WriteAt(data[off:min(off+1<<20, len(data))], int64(off))
		}
		_, _ = f.OS().WriteAt(data[:2*chunk], 0)
		f.Finish(nil)
	}()
	api := &fakeUpload{pieces: map[int][]byte{}, refuse: 2}
	var sent, paced int64
	var mu sync.Mutex
	file, size, err := uploadFile(context.Background(), api, Video{Name: "x.mp4", File: f,
		Pace: func(_ context.Context, n int) error { mu.Lock(); paced += int64(n); mu.Unlock(); return nil },
		Progress: func(n int64) {
			mu.Lock()
			defer mu.Unlock()
			if sent == 0 {
				close(started)
			}
			sent = max(sent, n)
		},
	})
	if err != nil || size != int64(len(data)) || sent != size || paced != size {
		t.Fatalf("size %d, sent %d, paced %d, %v", size, sent, paced, err)
	}
	got, err := api.assemble(file)
	if err != nil || !bytes.Equal(got, data) {
		t.Fatalf("the film changed on the way: %d bytes, %v", len(got), err)
	}
	if n := len(api.pieces); api.totals[0] != n || api.totals[1] != n || api.totals[2] != -1 {
		t.Fatalf("totals told with each piece: %v", api.totals)
	}
}

// A part that passed the limit: what was sent leaves the channel and the
// video is made again in more parts.
func TestTooBigIsMadeAgain(t *testing.T) {
	fc := newFake()
	s, st := newService(t, fc)
	var tries []int
	s.prepare = func(ctx context.Context, f *store.TelegramFile, o PrepareOptions) (*Prepared, error) {
		tries = append(tries, o.Try)
		n := o.Try + 2
		p := inMemory(t, 1920, 800, 5400, 5400/float64(n), slices.Repeat([][]byte{video}, n)...)
		if o.Try < 2 {
			next, sent := p.Next, 0
			p.Next = func(ctx context.Context) (*PreparedPart, error) {
				if sent++; sent == 2 {
					return nil, ramfile.ErrTooBig
				}
				return next(ctx)
			}
		}
		return p, nil
	}
	s.Start()
	ctx := context.Background()
	f, _, _ := s.Enqueue(ctx, Request{ItemType: "movie", ItemID: "tt11", Title: "Grande", Source: json.RawMessage(`{"url":"x"}`)})
	waitFor(t, "upload", func() bool { return statusOf(st, f.ID) == store.TelegramDone })
	got, _ := st.GetTelegramFile(ctx, f.ID)
	fc.mu.Lock()
	defer fc.mu.Unlock()
	if !slices.Equal(tries, []int{0, 1, 2}) || len(got.Parts) != 4 || len(fc.msgs) != 4 || len(fc.deleted) != 2 {
		t.Fatalf("tries %v, %d parts, %d in the channel, deleted %v", tries, len(got.Parts), len(fc.msgs), fc.deleted)
	}
}

// Following who watches, the upload may take so long that Telegram forgets the
// first pieces: the video goes again at once, without waiting for anybody.
func TestForgottenPiecesAreSentAgain(t *testing.T) {
	if !tgerr.Is(tgerr.New(400, "FILE_PART_7_MISSING"), partMissing) {
		t.Fatal("this is not how Telegram says it")
	}
	fc := newFake()
	fc.failAt, fc.failErr = 1, fmt.Errorf("publicar no canal: %w", errPartsGone)
	s, st := newService(t, fc)
	var alone []bool
	made := s.prepare
	s.prepare = func(ctx context.Context, f *store.TelegramFile, o PrepareOptions) (*Prepared, error) {
		alone = append(alone, o.Alone)
		return made(ctx, f, o)
	}
	s.Start()
	ctx := context.Background()
	f, _, _ := s.Enqueue(ctx, Request{ItemType: "movie", ItemID: "tt12", Title: "Devagar", Source: json.RawMessage(`{"url":"x"}`)})
	waitFor(t, "upload", func() bool { return statusOf(st, f.ID) == store.TelegramDone })
	if !slices.Equal(alone, []bool{false, true}) {
		t.Fatalf("made with Alone = %v", alone)
	}
}
