package stremio

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestEncodeURIComponent(t *testing.T) {
	cases := map[string]string{
		"matrix":        "matrix",
		"the matrix":    "the%20matrix",
		"a&b=c":         "a%26b%3Dc",
		"ação":          "a%C3%A7%C3%A3o",
		"-_.!~*'()":     "-_.!~*'()",
		"tt0944947:1:1": "tt0944947%3A1%3A1",
		"100% real/ok?": "100%25%20real%2Fok%3F",
	}
	for in, want := range cases {
		if got := EncodeURIComponent(in); got != want {
			t.Errorf("EncodeURIComponent(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestBuildURL(t *testing.T) {
	cases := []struct {
		transport string
		path      ResourcePath
		want      string
	}{
		{"https://v3-cinemeta.strem.io/manifest.json",
			ResourcePath{Resource: "catalog", Type: "movie", ID: "top"},
			"https://v3-cinemeta.strem.io/catalog/movie/top.json"},
		{"https://v3-cinemeta.strem.io/manifest.json",
			ResourcePath{Resource: "catalog", Type: "movie", ID: "top", Extra: []ExtraValue{{"search", "the matrix"}, {"skip", "100"}}},
			"https://v3-cinemeta.strem.io/catalog/movie/top/search=the%20matrix&skip=100.json"},
		{"https://torrentio.strem.fun/providers=yts%7Ceztv/manifest.json",
			ResourcePath{Resource: "stream", Type: "series", ID: "tt0944947:1:1"},
			"https://torrentio.strem.fun/providers=yts%7Ceztv/stream/series/tt0944947%3A1%3A1.json"},
	}
	for _, c := range cases {
		got, err := BuildURL(c.transport, c.path)
		if err != nil {
			t.Fatalf("BuildURL: %v", err)
		}
		if got != c.want {
			t.Errorf("BuildURL = %q\n want %q", got, c.want)
		}
	}
}

func TestNormalizeTransportURL(t *testing.T) {
	ok := map[string]string{
		"stremio://torrentio.strem.fun/manifest.json":   "https://torrentio.strem.fun/manifest.json",
		"https://torrentio.strem.fun":                   "https://torrentio.strem.fun/manifest.json",
		"https://torrentio.strem.fun/configure":         "https://torrentio.strem.fun/manifest.json",
		" https://v3-cinemeta.strem.io/manifest.json ":  "https://v3-cinemeta.strem.io/manifest.json",
		"https://a.example/cfg=abc%7Cdef/manifest.json": "https://a.example/cfg=abc%7Cdef/manifest.json",
	}
	for in, want := range ok {
		got, err := NormalizeTransportURL(in)
		if err != nil || got != want {
			t.Errorf("NormalizeTransportURL(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	for _, bad := range []string{"", "ftp://x/manifest.json", "not a url", "https://x.example/stremio/v1"} {
		if _, err := NormalizeTransportURL(bad); err == nil {
			t.Errorf("NormalizeTransportURL(%q) should fail", bad)
		}
	}
}

const sampleManifest = `{
  "id": "org.test.sample", "version": "1.0.0", "name": "Sample", "description": "test",
  "types": ["movie", "series"],
  "idPrefixes": ["tt"],
  "resources": ["catalog", {"name": "meta", "types": ["movie"], "idPrefixes": ["tt"]}, "stream"],
  "catalogs": [
    {"type": "movie", "id": "top", "name": "Top", "extra": [{"name": "search"}, {"name": "skip"}]},
    {"type": "movie", "id": "searchonly", "extra": [{"name": "search", "isRequired": true}]},
    {"type": "series", "id": "legacy", "extraSupported": ["genre"], "genres": ["Drama"]}
  ]
}`

func TestIsResourceSupported(t *testing.T) {
	m, lint := LintManifest([]byte(sampleManifest))
	if !lint.Valid {
		t.Fatalf("manifest should be valid: %v", lint.Errors)
	}
	cases := []struct {
		p    ResourcePath
		want bool
	}{
		{ResourcePath{Resource: "catalog", Type: "movie", ID: "top"}, true},
		{ResourcePath{Resource: "catalog", Type: "movie", ID: "top", Extra: []ExtraValue{{"search", "x"}}}, true},
		{ResourcePath{Resource: "catalog", Type: "movie", ID: "top", Extra: []ExtraValue{{"genre", "x"}}}, false},
		{ResourcePath{Resource: "catalog", Type: "movie", ID: "searchonly"}, false}, // required extra missing
		{ResourcePath{Resource: "catalog", Type: "movie", ID: "searchonly", Extra: []ExtraValue{{"search", "x"}}}, true},
		{ResourcePath{Resource: "catalog", Type: "series", ID: "legacy", Extra: []ExtraValue{{"genre", "Drama"}}}, true},
		{ResourcePath{Resource: "meta", Type: "movie", ID: "tt123"}, true},
		{ResourcePath{Resource: "meta", Type: "series", ID: "tt123"}, false}, // resource restricted to movie
		{ResourcePath{Resource: "stream", Type: "series", ID: "tt123:1:1"}, true},
		{ResourcePath{Resource: "stream", Type: "movie", ID: "kitsu:1"}, false}, // idPrefixes
		{ResourcePath{Resource: "subtitles", Type: "movie", ID: "tt1"}, false},
	}
	for _, c := range cases {
		if got := m.IsResourceSupported(c.p); got != c.want {
			t.Errorf("IsResourceSupported(%s) = %v, want %v", c.p.String(), got, c.want)
		}
	}
}

func TestLintManifest(t *testing.T) {
	_, lint := LintManifest([]byte(`{"id":"x","name":"X","version":"not-semver","resources":[],"types":[]}`))
	if lint.Valid {
		t.Fatal("expected invalid manifest")
	}
	_, lint = LintManifest([]byte(`not json`))
	if lint.Valid {
		t.Fatal("expected invalid JSON to fail")
	}
}

func TestStreamFileIdxAsString(t *testing.T) {
	var s Stream
	if err := json.Unmarshal([]byte(`{"infoHash":"abc","fileIdx":"3"}`), &s); err != nil {
		t.Fatal(err)
	}
	if s.FileIdx == nil || *s.FileIdx != 3 {
		t.Fatalf("fileIdx = %v", s.FileIdx)
	}
}

func TestRedactURL(t *testing.T) {
	got := RedactURL("https://torrentio.strem.fun/realdebrid=ABCDEFGHIJKLMNOPQRSTUVWXYZ123456/manifest.json")
	if got == "" || strings.Contains(got, "ABCDEFGHIJKLMNOPQRSTUVWXYZ123456") {
		t.Fatalf("secret leaked: %q", got)
	}
}
