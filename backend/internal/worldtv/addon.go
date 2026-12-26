package worldtv

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/dhqdev/vision/backend/internal/stremio"
)

// AddonID names the add-on in the catalog and in its manifest.
const AddonID = "canais-do-mundo"

// The add-on answers here, inside the process: the name (".internal" is
// reserved for private use) never goes out to the network.
const (
	host = "canais-do-mundo.vision.internal"
	URL  = "https://" + host + "/manifest.json"
)

// Channel ids say what a screen needs to know before opening one, wherever it
// found it (a category, the search, the favorites): the country and whether it
// only broadcasts on YouTube. "mundo:pt:<id>", "mundo:br:yt:<id>".
const (
	idPrefix  = "mundo:"
	idYouTube = "yt:"
)

// NeedsYouTube tells, by its id, whether a channel only broadcasts there.
func NeedsYouTube(id string) bool {
	return strings.HasPrefix(id, idPrefix) && strings.Contains(id, ":"+idYouTube)
}

const (
	catBrazil  = "brasil"
	catCountry = "paises"
	catSearch  = "busca"
	pageSize   = 100
	// firstList: how long a request waits for the list right after the
	// server starts, instead of failing.
	firstList = 8 * time.Second
)

// Meta is the channel as an add-on lists it.
func (c *Channel) Meta() stremio.MetaPreview {
	id := idPrefix + c.Country + ":"
	if c.OnlyYouTube() {
		id += idYouTube
	}
	id += c.ID
	return stremio.MetaPreview{
		ID: id, Type: "tv", Name: c.Name, Logo: c.Logo, PosterShape: "square",
		Genres: c.Genres, Description: CountryName(c.Country), BehaviorHints: stremio.MetaBehaviorHints{IsLive: true, DefaultVideoID: id},
	}
}

func (c *Channel) streams() []stremio.Stream {
	out := make([]stremio.Stream, 0, len(c.Streams)+len(c.YouTube))
	for _, u := range c.Streams {
		out = append(out, stremio.Stream{Name: "Canais do mundo", Title: c.Name, URL: u})
	}
	for _, id := range c.YouTube {
		out = append(out, stremio.Stream{Name: "YouTube", Title: c.Name, YtID: id})
	}
	return out
}

// Transport answers the add-on's address here and sends everything else on.
func (l *List) Transport(next http.RoundTripper) http.RoundTripper {
	if next == nil {
		next = http.DefaultTransport
	}
	return transport{l, next}
}

type transport struct {
	list *List
	next http.RoundTripper
}

func (t transport) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Host != host {
		return t.next.RoundTrip(r)
	}
	if r.Body != nil {
		r.Body.Close()
	}
	status, body, maxAge := http.StatusOK, []byte(nil), 0
	v, age, err := t.list.answer(r.Context(), r.URL)
	switch {
	case errors.Is(err, errMissing):
		status = http.StatusNotFound
	case r.Context().Err() != nil:
		return nil, r.Context().Err()
	case err != nil:
		status = http.StatusServiceUnavailable
	default:
		maxAge = int(age.Seconds())
		if body, err = json.Marshal(v); err != nil {
			return nil, err
		}
	}
	h := http.Header{"Content-Type": {"application/json; charset=utf-8"}, "Cache-Control": {"max-age=" + strconv.Itoa(maxAge)}}
	return &http.Response{
		Status: strconv.Itoa(status) + " " + http.StatusText(status), StatusCode: status, Proto: "HTTP/1.1", ProtoMajor: 1, ProtoMinor: 1,
		Header: h, Body: io.NopCloser(bytes.NewReader(body)), ContentLength: int64(len(body)), Request: r,
	}, nil
}

var errNotReady = errors.New("the list has not arrived yet")

// answer handles a request of the add-on protocol and says for how long the
// answer is good.
func (l *List) answer(ctx context.Context, u *url.URL) (any, time.Duration, error) {
	p := strings.TrimPrefix(u.EscapedPath(), "/")
	if p == "manifest.json" {
		return l.manifest(), time.Hour, nil
	}
	parts := strings.Split(strings.TrimSuffix(p, ".json"), "/")
	if len(parts) < 3 || parts[1] != "tv" {
		return nil, 0, errMissing
	}
	id, err := url.PathUnescape(parts[2])
	if err != nil {
		return nil, 0, errMissing
	}
	select {
	case <-l.ready:
	case <-ctx.Done():
		return nil, 0, ctx.Err()
	case <-time.After(firstList):
		return nil, 0, errNotReady
	}
	switch parts[0] {
	case stremio.ResourceCatalog:
		extra := url.Values{}
		if len(parts) > 3 {
			if extra, err = url.ParseQuery(parts[3]); err != nil {
				return nil, 0, errMissing
			}
		}
		list := l.catalog(id, extra)
		metas := make([]stremio.MetaPreview, 0, len(list))
		for _, c := range list {
			metas = append(metas, c.Meta())
		}
		return stremio.CatalogResponse{Metas: metas}, 30 * time.Minute, nil
	case stremio.ResourceMeta, stremio.ResourceStream:
		c := l.Get(id[strings.LastIndexByte(id, ':')+1:])
		if c == nil {
			return nil, 0, errMissing
		}
		if parts[0] == stremio.ResourceStream {
			return stremio.StreamsResponse{Streams: c.streams()}, 5 * time.Minute, nil
		}
		return map[string]any{"meta": stremio.Meta{MetaPreview: c.Meta(), Country: CountryName(c.Country)}}, time.Hour, nil
	}
	return nil, 0, errMissing
}

func (l *List) catalog(id string, extra url.Values) []*Channel {
	switch id {
	case catBrazil:
		return l.Of(homeCountry, true)
	case catSearch:
		return l.Search(extra.Get("search"), pageSize)
	case catCountry:
		for _, c := range l.Countries(true) {
			if c.Name == extra.Get("genre") {
				list := l.Of(c.Code, true)
				skip, _ := strconv.Atoi(extra.Get("skip"))
				skip = min(max(skip, 0), len(list))
				return list[skip:min(skip+pageSize, len(list))]
			}
		}
	}
	return nil
}

func (l *List) manifest() map[string]any {
	names := []string{}
	for _, c := range l.Countries(true) {
		names = append(names, c.Name)
	}
	type extra struct {
		Name       string   `json:"name"`
		IsRequired bool     `json:"isRequired,omitempty"`
		Options    []string `json:"options,omitempty"`
	}
	type catalog struct {
		Type  string  `json:"type"`
		ID    string  `json:"id"`
		Name  string  `json:"name"`
		Extra []extra `json:"extra,omitempty"`
	}
	return map[string]any{
		"id": AddonID, "version": "1.0.0", "name": "Canais do mundo",
		"description": "Canais abertos do Brasil e de mais de 170 países, conferidos quase todo dia. Lista do Famelack (famelack.com).",
		"types":       []string{"tv"}, "idPrefixes": []string{idPrefix},
		"resources": []string{stremio.ResourceCatalog, stremio.ResourceMeta, stremio.ResourceStream},
		"catalogs": []catalog{
			{Type: "tv", ID: catBrazil, Name: "Canais do Brasil"},
			{Type: "tv", ID: catCountry, Name: "Canais por país", Extra: []extra{{Name: "genre", IsRequired: true, Options: names}, {Name: "skip"}}},
			{Type: "tv", ID: catSearch, Name: "Canais do mundo", Extra: []extra{{Name: "search", IsRequired: true}}},
		},
	}
}
