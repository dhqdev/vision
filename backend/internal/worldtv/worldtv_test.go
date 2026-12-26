package worldtv

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/cache"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

const sample = `
{"nanoid":"aaaaaaaaaaaaa1","name":"TV Justiça","sources":{"youtube":["https://www.youtube-nocookie.com/embed/abcdefghijk"]},"languages":["por"],"country":"br","isGeoBlocked":false},
{"nanoid":"aaaaaaaaaaaaa2","name":"Record News","sources":{"streams":["https://a.example/1.m3u8","https://a.example/2.m3u8","ftp://x/y"]},"languages":["por"],"country":"br","isGeoBlocked":true},
{"nanoid":"aaaaaaaaaaaaa3","name":"Cartoon Network Latin America Brazil","sources":{"streams":["https://a.example/3.m3u8"]},"languages":["por"],"country":"br","isGeoBlocked":false},
{"nanoid":"aaaaaaaaaaaaa4","name":"BBC News","sources":{"streams":["https://a.example/4.m3u8"]},"languages":["eng"],"country":"uk","isGeoBlocked":false},
{"nanoid":"aaaaaaaaaaaaa5","name":"BBC One","sources":{"streams":["https://a.example/5.m3u8"]},"languages":["eng"],"country":"uk","isGeoBlocked":true},
{"nanoid":"aaaaaaaaaaaaa6","name":"RTP Mundo","sources":{"streams":["https://a.example/6.m3u8"],"youtube":["https://www.youtube-nocookie.com/embed/kjihgfedcba"]},"languages":["por"],"country":"pt","isGeoBlocked":false},
{"nanoid":"aaaaaaaaaaaaa7","name":"Camara de Sao Paulo: AO VIVO","sources":{"streams":["https://a.example/7.m3u8"]},"languages":[],"country":"br","isGeoBlocked":false},
{"nanoid":"aaaaaaaaaaaaa8","name":"Sem fonte","sources":{},"languages":[],"country":"br","isGeoBlocked":false},
{"nanoid":"aaaaaaaaaaaaa9","name":"Script","sources":{"youtube":["https://evil.example/embed/abcdefghijk"],"streams":["javascript:alert(1)"]},"languages":[],"country":"br","isGeoBlocked":false}`

// source is a fake dataset; hits counts the full downloads of the list.
func source(t *testing.T, hits *atomic.Int32, broken *atomic.Bool) *List {
	t.Helper()
	var filler strings.Builder
	for i := range 120 {
		fmt.Fprintf(&filler, `,{"nanoid":"filler%08d","name":"Channel %03d","sources":{"streams":["https://b.example/%d.m3u8"]},"languages":["eng"],"country":"us","isGeoBlocked":false}`, i, i, i)
	}
	files := map[string]string{
		"/tv/categories/news.json":    `[{"nanoid":"aaaaaaaaaaaaa2"},{"nanoid":"aaaaaaaaaaaaa4"},{"nanoid":"unknown"}]`,
		"/tv/categories/general.json": `[{"nanoid":"aaaaaaaaaaaaa2"},{"nanoid":"aaaaaaaaaaaaa7"}]`,
		"/data/channels.csv": "id,name,alt_names,network,owners,country,categories,is_nsfw,launched,closed,replaced_by,website\n" +
			"RecordNews.br,Record News,,,,BR,news,FALSE,,,,\nTVJustica.br,\"Justiça, TV\",TV Justica;TVJ,,,BR,legislative,FALSE,,,,\nBBCNews.uk,BBC News,,,,UK,news,FALSE,,,,\nRecordNews.us,Record News,,,,US,news,FALSE,,,,\n",
		"/data/logos.csv": "channel,feed,in_use,tags,width,height,format,url\n" +
			"RecordNews.br,SP,TRUE,,1,1,PNG,https://l.example/regional.png\nRecordNews.br,,TRUE,,1,1,PNG,https://l.example/record.png\n" +
			"RecordNews.us,,TRUE,,1,1,PNG,https://l.example/errado.png\nTVJustica.br,,TRUE,,1,1,SVG,https://l.example/justica.svg\nBBCNews.uk,,TRUE,,1,1,PNG,http://l.example/sem-https.png\n",
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if broken.Load() {
			http.Error(w, "fora do ar", http.StatusBadGateway)
			return
		}
		if r.URL.Path == "/tv/categories/all.json" {
			w.Header().Set("ETag", `"v1"`)
			if r.Header.Get("If-None-Match") == `"v1"` {
				w.WriteHeader(http.StatusNotModified)
				return
			}
			hits.Add(1)
			io.WriteString(w, "["+sample+filler.String()+"]")
			return
		}
		if body, ok := files[r.URL.Path]; ok {
			io.WriteString(w, body)
			return
		}
		http.NotFound(w, r)
	}))
	t.Cleanup(srv.Close)
	return New(srv.URL+"/tv", srv.URL+"/data", srv.Client(), slog.New(slog.DiscardHandler))
}

func names(list []*Channel) string {
	out := []string{}
	for _, c := range list {
		out = append(out, c.Name)
	}
	return strings.Join(out, "|")
}

func TestList(t *testing.T) {
	var hits atomic.Int32
	var broken atomic.Bool
	l := source(t, &hits, &broken)
	if err := l.Refresh(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got, want := names(l.Of("br", true)), "Câmara de São Paulo|Cartoon Network|Record News|TV Justiça"; got != want {
		t.Errorf("Brazil = %q, want %q", got, want)
	}
	if got, want := names(l.Of("br", false)), "Câmara de São Paulo|Cartoon Network|Record News"; got != want {
		t.Errorf("Brazil without YouTube = %q, want %q", got, want)
	}
	if got := names(l.Of("gb", true)); got != "BBC News" {
		t.Errorf("a channel blocked outside its country stayed: %q", got)
	}
	countries := l.Countries(false)
	if len(countries) != 4 || countries[0] != (Country{"br", "Brasil", 3}) || countries[1].Name != "Portugal" || countries[2] != (Country{"us", "Estados Unidos", 120}) || countries[3].Name != "Reino Unido" {
		t.Errorf("countries = %+v", countries)
	}
	rec := l.Get("aaaaaaaaaaaaa2")
	if len(rec.Streams) != 2 || strings.Join(rec.Genres, ",") != "Notícias" || rec.Logo != "https://l.example/record.png" {
		t.Errorf("Record News = %+v", rec)
	}
	if c := l.Get("aaaaaaaaaaaaa1"); c.Logo != "https://l.example/justica.svg" || c.YouTube[0] != "abcdefghijk" {
		t.Errorf("TV Justiça = %+v", c)
	}
	if c := l.Get("aaaaaaaaaaaaa4"); c.Logo != "" {
		t.Errorf("insecure logo accepted: %q", c.Logo)
	}
	if l.Get("aaaaaaaaaaaaa8") != nil || l.Get("aaaaaaaaaaaaa9") != nil {
		t.Error("channels without a valid source stayed")
	}

	// The search: exact name, then the others; a country brings its channels.
	if got := names(l.Search("record news", 10)); got != "Record News" {
		t.Errorf("search = %q", got)
	}
	if got := names(l.Search("NEWS", 10)); got != "Record News|BBC News" {
		t.Errorf("search = %q", got)
	}
	if got := names(l.Search("justica", 10)); got != "TV Justiça" {
		t.Errorf("search without accents = %q", got)
	}
	if got := names(l.Search("Portugal", 10)); got != "RTP Mundo" {
		t.Errorf("search by country = %q", got)
	}
	if l.Search("  ", 10) != nil {
		t.Error("an empty search found channels")
	}

	// Nothing changed: the list is not downloaded again. The source fails: the
	// list stays.
	if err := l.Refresh(t.Context()); err != nil || hits.Load() != 1 {
		t.Errorf("second refresh: err %v, downloads %d", err, hits.Load())
	}
	broken.Store(true)
	if err := l.Refresh(t.Context()); err == nil || len(l.Of("br", true)) != 4 || l.Status().Error == "" {
		t.Errorf("after a failure: err %v, status %+v", err, l.Status())
	}
}

// The rest of Vision reaches the list as any other add-on.
func TestAddon(t *testing.T) {
	var hits atomic.Int32
	var broken atomic.Bool
	l := source(t, &hits, &broken)
	outside := false
	next := roundTrip(func(r *http.Request) (*http.Response, error) {
		outside = true
		return nil, fmt.Errorf("no network: %s", r.URL)
	})
	client := stremio.NewClient(&http.Client{Transport: l.Transport(next)}, cache.New[[]byte](100), 2*time.Second)
	m, _, lint, err := client.FetchManifest(t.Context(), URL)
	if err != nil || !lint.Valid || m.ID != AddonID || len(m.Catalogs) != 3 {
		t.Fatalf("manifest = %+v, %v, %v", m, lint, err)
	}
	// Asked before the list arrives: the answer waits for it.
	go func() { time.Sleep(50 * time.Millisecond); _ = l.Refresh(context.Background()) }()
	get := func(p stremio.ResourcePath, out any) error {
		if !m.IsResourceSupported(p) {
			return fmt.Errorf("%s not supported by the manifest", p)
		}
		return client.Get(t.Context(), URL, p, out)
	}
	var cat stremio.CatalogResponse
	if err := get(stremio.ResourcePath{Resource: "catalog", Type: "tv", ID: "brasil"}, &cat); err != nil || len(cat.Metas) != 4 {
		t.Fatalf("Brazil = %+v, %v", cat, err)
	}
	if cat.Metas[3].ID != "mundo:br:yt:aaaaaaaaaaaaa1" || cat.Metas[2].ID != "mundo:br:aaaaaaaaaaaaa2" {
		t.Errorf("ids = %q, %q", cat.Metas[3].ID, cat.Metas[2].ID)
	}
	if !NeedsYouTube(cat.Metas[3].ID) || NeedsYouTube(cat.Metas[2].ID) || NeedsYouTube("canal:yt:1") {
		t.Error("the id does not tell which channels need YouTube")
	}
	us := []stremio.ExtraValue{{Name: "genre", Value: "Estados Unidos"}, {Name: "skip", Value: "100"}}
	if err := get(stremio.ResourcePath{Resource: "catalog", Type: "tv", ID: "paises", Extra: us}, &cat); err != nil || len(cat.Metas) != 20 || cat.Metas[0].Name != "Channel 100" {
		t.Errorf("second page of a country = %d, %v", len(cat.Metas), err)
	}
	if err := get(stremio.ResourcePath{Resource: "catalog", Type: "tv", ID: "busca", Extra: []stremio.ExtraValue{{Name: "search", Value: "BBC & cia/ção"}}}, &cat); err != nil || len(cat.Metas) != 0 {
		t.Errorf("search = %+v, %v", cat.Metas, err)
	}
	var st stremio.StreamsResponse
	if err := get(stremio.ResourcePath{Resource: "stream", Type: "tv", ID: "mundo:pt:aaaaaaaaaaaaa6"}, &st); err != nil || len(st.Streams) != 2 || st.Streams[0].URL == "" || st.Streams[1].YtID != "kjihgfedcba" {
		t.Errorf("streams = %+v, %v", st, err)
	}
	// The channel had only YouTube when the screen saved it, and now has more.
	if err := get(stremio.ResourcePath{Resource: "stream", Type: "tv", ID: "mundo:br:yt:aaaaaaaaaaaaa2"}, &st); err != nil || len(st.Streams) != 2 {
		t.Errorf("streams by the old id = %+v, %v", st, err)
	}
	if err := get(stremio.ResourcePath{Resource: "stream", Type: "tv", ID: "mundo:br:naoexiste"}, &st); err == nil {
		t.Error("an unknown channel had streams")
	}
	if outside {
		t.Error("a request for the list left the process")
	}
	if err := client.Get(t.Context(), "https://outro.example/manifest.json", stremio.ResourcePath{Resource: "catalog", Type: "tv", ID: "x"}, &cat); err == nil || !outside {
		t.Error("the other add-ons should use the network")
	}
}

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// A cut or emptied file does not replace a good list.
func TestTooFewChannels(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, "[]") }))
	defer srv.Close()
	l := New(srv.URL, "", srv.Client(), slog.New(slog.DiscardHandler))
	if err := l.Refresh(t.Context()); err == nil {
		t.Error("an empty list was accepted")
	}
	if New("", "", nil, nil).Enabled() || len(New("", "", nil, nil).Countries(true)) != 0 {
		t.Error("without a source the list is off")
	}
}

func TestCountryNames(t *testing.T) {
	for code, want := range map[string]string{"br": "Brasil", "us": "Estados Unidos", "gb": "Reino Unido", "xk": "Kosovo", "nl": "Holanda", "zz": "ZZ"} {
		if got := CountryName(code); got != want {
			t.Errorf("CountryName(%q) = %q, want %q", code, got, want)
		}
	}
	if b, _ := json.Marshal(countryNames); strings.Contains(string(b), "\\n") {
		t.Error("a country name has a line break")
	}
}
