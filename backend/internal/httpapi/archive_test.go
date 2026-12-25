package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"

	"github.com/dhqdev/vision/backend/internal/store"
	"github.com/dhqdev/vision/backend/internal/telegram"
)

// channel is a Telegram channel with one video.
type channel struct{ video []byte }

func (c *channel) Check(context.Context) error { return nil }
func (c *channel) Close()                      {}
func (c *channel) Upload(context.Context, telegram.Video) (telegram.Uploaded, error) {
	return telegram.Uploaded{}, errors.New("not in this test")
}
func (c *channel) Size(context.Context, int64) (int64, error) { return int64(len(c.video)), nil }
func (c *channel) Read(_ context.Context, _, off, n int64, w io.Writer) error {
	_, err := w.Write(c.video[off : off+n])
	return err
}
func (c *channel) Delete(context.Context, int64) error { return nil }

// filmAddon lists a dubbed source and one in the original audio.
func filmAddon(t *testing.T) *httptest.Server {
	t.Helper()
	mux := http.NewServeMux()
	send := func(w http.ResponseWriter, v any) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(v)
	}
	mux.HandleFunc("/manifest.json", func(w http.ResponseWriter, r *http.Request) {
		send(w, map[string]any{"id": "org.vision.film", "version": "1.0.0", "name": "Film", "types": []string{"movie"}, "idPrefixes": []string{"tt"}, "resources": []any{"stream"}, "catalogs": []any{}})
	})
	mux.HandleFunc("/stream/movie/{id}", func(w http.ResponseWriter, r *http.Request) {
		send(w, map[string]any{"streams": []any{
			map[string]any{"name": "Film\n1080p", "title": "Filme.2020.1080p.WEB.DUAL.mkv\n💾 2.1 GB", "url": "https://cdn.example/filme-dual.mkv"},
			map[string]any{"name": "Film\n1080p", "title": "Movie.2020.1080p.WEB.x264.mp4\n💾 2.0 GB", "url": "https://cdn.example/movie.mp4"},
		}})
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return srv
}

// What someone watches is archived in the channel, and the next time the title
// plays from there, in the version each viewer prefers.
func TestSecondPlayComesFromTheArchive(t *testing.T) {
	ch := &channel{video: bytes.Repeat([]byte("0123456789"), 1000)}
	var tg *telegram.Service
	api := newTestAPI(t, []string{filmAddon(t).URL + "/manifest.json"}, true, func(d *Deps) {
		tg = telegram.New(telegram.Config{Configured: true}, d.Store, ch, nil, slog.New(slog.NewTextHandler(io.Discard, nil)))
		d.Telegram = tg
	})
	ctx := context.Background()
	var admin, ana tokenResp
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "dono@example.com", "password": "senha-forte-123", "name": "Dono"}, 201, &admin)
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "ana@example.com", "password": "senha-forte-123", "name": "Ana"}, 201, &ana)
	tok := ana.AccessToken
	type list struct {
		Streams     []StreamItem `json:"streams"`
		Recommended *StreamItem  `json:"recommended"`
		Languages   struct {
			List []streamLanguage `json:"list"`
		} `json:"languages"`
	}
	get := func(tok, query string) list {
		t.Helper()
		var l list
		api.do("GET", "/api/streams/movie/tt0000001"+query, tok, nil, 200, &l)
		if l.Recommended == nil {
			t.Fatalf("nothing recommended%s: %+v", query, l)
		}
		return l
	}
	beat := func(it *StreamItem, source, audio, original string) {
		t.Helper()
		api.do("POST", "/api/playback/heartbeat", tok, map[string]any{"sessionId": "sessao-1234", "type": "movie", "id": "tt0000001", "videoId": "tt0000001", "name": "Filme",
			"source": source, "position": 25, "duration": 5400, "playing": true, "watched": 25, "stream": it.Stream, "ref": it.Ref, "audio": audio, "original": original}, 204, nil)
	}
	copies := func() []store.TelegramFile {
		t.Helper()
		l, err := api.store.TelegramCopies(ctx, "movie", "tt0000001")
		if err != nil {
			t.Fatal(err)
		}
		return l
	}

	// The first time there is nothing in the channel: the source of the add-on
	// plays, and 20 seconds later it is queued.
	first := get(tok, "").Recommended
	if first.Addon.Key == telegramKey || first.Audio != audioDubbed {
		t.Fatalf("first = %+v", first)
	}
	beat(first, "http", "pt-BR", "en")
	l := copies()
	if len(l) != 1 || l[0].Status != store.TelegramPending || l[0].ContentID != "movie:tt0000001" || l[0].Original != "en" || !strings.Contains(l[0].Source, "filme-dual.mkv") {
		t.Fatalf("queued = %+v", l)
	}
	// Still being sent: nothing changes in the list.
	if r := get(tok, "").Recommended; r.Addon.Key == telegramKey {
		t.Fatal("offered before it is there")
	}
	if err := api.store.FinishTelegramFile(ctx, l[0].ID, store.TelegramUpload{Parts: []store.TelegramPart{{MessageID: 7, Size: int64(len(ch.video))}}, Audio: []string{"pt", "en"}, AllAudio: true, Width: 1920, Height: 800, Duration: 5400}); err != nil {
		t.Fatal(err)
	}

	// The second time it comes from the channel, for each one's preference.
	for _, c := range []struct{ query, audio, lang, link string }{
		{"", audioDubbed, "pt-BR", ""},
		{"?audio=dublado", audioDubbed, "pt-BR", ""},
		{"?audio=legendado", audioSubbed, "original", "1"},
		{"?lang=en", audioSubbed, "original", "1"},
	} {
		for who, tok := range map[string]string{"client": tok, "owner": admin.AccessToken} {
			r := get(tok, c.query).Recommended
			if r.Addon.Key != telegramKey || r.Audio != c.audio || r.Lang != c.lang {
				t.Errorf("%s%s plays %s, %s, %s", who, c.query, r.Addon.Key, r.Audio, r.Lang)
				continue
			}
			if q := streamQuery(t, r.Playback.URL).Get("audio"); q != c.link {
				t.Errorf("%s%s asks for track %q, want %q", who, c.query, q, c.link)
			}
			if _, b, _ := api.get(r.Playback.URL, "", 200); !bytes.Equal(b, ch.video) {
				t.Errorf("%s%s played %d bytes", who, c.query, len(b))
			}
		}
	}
	// The choice of language in the player: each one once, from the channel.
	all := get(tok, "")
	var langs []string
	for _, l := range all.Languages.List {
		langs = append(langs, l.Lang)
		if it := all.Streams[l.Index]; it.Addon.Key != telegramKey {
			t.Errorf("%s comes from %s", l.Lang, it.Addon.Key)
		}
	}
	if !slices.Equal(langs, []string{"pt-BR", "original"}) {
		t.Errorf("languages = %v", langs)
	}
	if r := all.Recommended; r.Label != "Full HD · Dublado · 0 MB" {
		t.Errorf("label = %q", r.Label)
	}
	// Playing from the channel, or the original audio from an add-on, archives nothing else.
	beat(all.Recommended, "telegram", "pt-BR", "en")
	beat(first, "http", "original", "en")
	if l := copies(); len(l) != 1 || l[0].Status != store.TelegramDone {
		t.Fatalf("archived again: %+v", l)
	}
}

// A copy that has only one version is offered for that one; the others still
// play from the add-ons, and get a copy of their own.
func TestArchivedCopyOfOneVersion(t *testing.T) {
	api := newTestAPI(t, []string{filmAddon(t).URL + "/manifest.json"}, true, func(d *Deps) {
		d.Telegram = telegram.New(telegram.Config{Configured: true}, d.Store, &channel{video: []byte("0123456789")}, nil, slog.New(slog.NewTextHandler(io.Discard, nil)))
	})
	ctx := context.Background()
	var user tokenResp
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "dono@example.com", "password": "senha-forte-123", "name": "Dono"}, 201, &user)
	archive := func(id string, audio ...string) {
		t.Helper()
		f, _, err := api.store.QueueTelegramFile(ctx, &store.TelegramFile{ContentID: "movie:" + id, ItemType: "movie", ItemID: id, VideoID: id, Title: "Filme", Source: `{"url":"https://cdn.example/old.mkv"}`, Original: "en"})
		if err != nil {
			t.Fatal(err)
		}
		if err := api.store.FinishTelegramFile(ctx, f.ID, store.TelegramUpload{Parts: []store.TelegramPart{{MessageID: 7, Size: 10}}, Audio: audio, Height: 1080}); err != nil {
			t.Fatal(err)
		}
	}
	recommended := func(id, query string) string {
		t.Helper()
		var l struct {
			Recommended StreamItem `json:"recommended"`
		}
		api.do("GET", "/api/streams/movie/"+id+query, user.AccessToken, nil, 200, &l)
		if l.Recommended.Addon.Key == telegramKey {
			return "channel, " + l.Recommended.Audio
		}
		return "add-on, " + l.Recommended.Audio
	}
	archive("tt1", "pt")
	archive("tt2", "en")
	archive("tt3") // sent before the language was kept: not known
	archive("tt4", "es")
	for _, c := range []struct{ id, query, want string }{
		{"tt1", "", "channel, dublado"},
		{"tt1", "?audio=legendado", "add-on, legendado"},
		{"tt2", "", "add-on, dublado"},
		{"tt2", "?audio=legendado", "channel, legendado"},
		{"tt3", "", "add-on, dublado"},
		{"tt3", "?audio=legendado", "add-on, legendado"},
		{"tt4", "", "add-on, dublado"},
		{"tt4", "?audio=legendado", "add-on, legendado"}, // a Spanish dub is not the original audio
		{"tt4", "?lang=es", "channel, legendado"},
	} {
		if got := recommended(c.id, c.query); got != c.want {
			t.Errorf("%s%s: %s, want %s", c.id, c.query, got, c.want)
		}
	}
	// Who watches what the copy does not have gets one of their own.
	api.do("POST", "/api/playback/heartbeat", user.AccessToken, map[string]any{"sessionId": "sessao-1234", "type": "movie", "id": "tt1", "name": "Filme", "source": "http",
		"position": 25, "duration": 5400, "playing": true, "watched": 25, "stream": map[string]any{"name": "Film", "title": "Movie.2020.1080p.mp4", "url": "https://cdn.example/movie.mp4"}}, 204, nil)
	l, _ := api.store.TelegramCopies(ctx, "movie", "tt1")
	if len(l) != 2 || !slices.ContainsFunc(l, func(f store.TelegramFile) bool {
		return f.ContentID == "movie:tt1|original" && f.Title == "Filme (legendado)" && f.Status == store.TelegramPending
	}) {
		t.Fatalf("rows = %+v", l)
	}
}

func streamQuery(t *testing.T, link string) url.Values {
	t.Helper()
	u, err := url.Parse(link)
	if err != nil {
		t.Fatal(err)
	}
	return u.Query()
}

func TestWatchedVersion(t *testing.T) {
	for _, c := range []struct{ reported, title, want string }{
		{"pt-BR", "Movie.2020.1080p", "pt-BR"},
		{"pt", "Movie.2020.1080p", "pt-BR"},
		{"original", "Filme Dublado", "original"},
		{"es", "Filme Dublado", "es"},
		{"", "Filme.2020.1080p.DUBLADO", "pt-BR"},
		{"", "Filme.2020.1080p.DUAL", "pt-BR"},
		{"", "Movie.2020.1080p.WEB", "original"},
		{"", "Movie.2020.1080p.WEB 🇪🇸", "es"},
		{"../../etc", "Movie.2020.1080p.WEB", "original"},
	} {
		b, _ := json.Marshal(map[string]string{"title": c.title, "url": "http://x"})
		if got := watchedVersion(c.reported, b); got != c.want {
			t.Errorf("%q, %q: %q, want %q", c.reported, c.title, got, c.want)
		}
	}
	if got := watchedVersion("", json.RawMessage("nada")); got != "original" {
		t.Errorf("%q", got)
	}
}
