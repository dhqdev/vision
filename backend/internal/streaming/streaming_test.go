package streaming

import (
	"bytes"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/stremio"
)

func TestParseEpisode(t *testing.T) {
	cases := []struct {
		path    string
		season  int
		episode int
		ok      bool
	}{
		{"Show.Name.S02E05.1080p.WEB.mkv", 2, 5, true},
		{"show.name.s1e3.mp4", 1, 3, true},
		{"Show Name 3x07 HDTV.avi", 3, 7, true},
		{"Season 2/Episode 04.mkv", 2, 4, true},
		{"Movie.2010.1080p.mkv", 0, 0, false},
	}
	for _, c := range cases {
		info, ok := ParseEpisode(c.path)
		if ok != c.ok {
			t.Errorf("ParseEpisode(%q) ok = %v, want %v", c.path, ok, c.ok)
			continue
		}
		if ok && (info.Season != c.season || len(info.Episodes) == 0 || info.Episodes[0] != c.episode) {
			t.Errorf("ParseEpisode(%q) = %+v, want S%dE%d", c.path, info, c.season, c.episode)
		}
	}
}

func TestGuessFileIdx(t *testing.T) {
	files := []TorrentFile{
		{Path: "Show/Sample/sample.mkv", Length: 50 << 20},
		{Path: "Show/Show.S01E01.mkv", Length: 900 << 20},
		{Path: "Show/Show.S01E02.mkv", Length: 950 << 20},
		{Path: "Show/Show.S01E02.srt", Length: 1 << 10},
		{Path: "Show/extras.nfo", Length: 1 << 10},
	}
	if got := GuessFileIdx(files, 1, 1); got != 1 {
		t.Errorf("S01E01 -> %d, want 1", got)
	}
	if got := GuessFileIdx(files, 1, 2); got != 2 {
		t.Errorf("S01E02 -> %d, want 2", got)
	}
	if got := GuessFileIdx(files, 0, 0); got != 2 {
		t.Errorf("largest video -> %d, want 2", got)
	}
	if got := GuessFileIdx(nil, 0, 0); got != -1 {
		t.Errorf("empty -> %d, want -1", got)
	}
}

func TestSeriesInfo(t *testing.T) {
	if s, e := SeriesInfo("tt0944947:3:9"); s != 3 || e != 9 {
		t.Errorf("tt: got %d,%d", s, e)
	}
	if s, e := SeriesInfo("kitsu:1376:12"); s != 1 || e != 12 {
		t.Errorf("kitsu: got %d,%d", s, e)
	}
	if s, e := SeriesInfo("tt0111161"); s != 0 || e != 0 {
		t.Errorf("movie: got %d,%d", s, e)
	}
}

func TestNormalizeInfoHash(t *testing.T) {
	hex := "c9e15763f722f23e98a29decdfae341b98d53056"
	if got := NormalizeInfoHash(strings.ToUpper(hex)); got != hex {
		t.Errorf("hex: %q", got)
	}
	// base32 of the same hash
	if got := NormalizeInfoHash("ZHQVOY7XELZD5GFCTXWN7LRUDOMNKMCW"); got != hex {
		t.Errorf("base32: %q", got)
	}
	if NormalizeInfoHash("xyz") != "" {
		t.Error("invalid hash should normalize to empty")
	}
}

func TestParseMagnet(t *testing.T) {
	ih, tr := ParseMagnet("magnet:?xt=urn:btih:C9E15763F722F23E98A29DECDFAE341B98D53056&dn=x&tr=udp%3A%2F%2Ftracker.example%3A1337%2Fannounce")
	if ih != "c9e15763f722f23e98a29decdfae341b98d53056" {
		t.Errorf("info hash = %q", ih)
	}
	if len(tr) != 1 || tr[0] != "udp://tracker.example:1337/announce" {
		t.Errorf("trackers = %v", tr)
	}
}

func TestParseInfo(t *testing.T) {
	st := stremio.Stream{
		Name:  "Torrentio\n1080p",
		Title: "Movie.2010.1080p.BluRay.x265.HDR.DDP5.1.Dublado\n👤 120 💾 2.5 GB ⚙️ YTS\n🇧🇷 / 🇺🇸",
	}
	info := ParseInfo(st)
	if info.Resolution != 1080 || info.Quality != "1080p" {
		t.Errorf("quality = %q (%d)", info.Quality, info.Resolution)
	}
	if info.Seeders != 120 {
		t.Errorf("seeders = %d", info.Seeders)
	}
	if info.Size < 2<<30 || info.Size > 3<<30 {
		t.Errorf("size = %d", info.Size)
	}
	if info.Codec == "" {
		t.Error("codec not detected")
	}
	if !containsStr(info.Languages, "pt-BR") {
		t.Errorf("languages = %v", info.Languages)
	}
}

func containsStr(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}

func TestSigner(t *testing.T) {
	s := NewSigner([]byte("0123456789abcdef0123456789abcdef"), time.Hour)
	signed := s.Sign("/api/stream/proxy", url.Values{"u": {"https://example.com/a.mp4"}})
	u, _ := url.Parse(signed)
	if err := s.Verify(u.Path, u.Query()); err != nil {
		t.Fatalf("valid signature rejected: %v", err)
	}
	// seeking a transcode (t) or picking an audio track keeps the link valid
	q := u.Query()
	q.Set("t", "120")
	q.Set("audio", "1")
	if err := s.Verify(u.Path, q); err != nil {
		t.Fatalf("t/audio must not be signed: %v", err)
	}
	// tampered query
	q = u.Query()
	q.Set("u", "https://evil.example/")
	if err := s.Verify(u.Path, q); err == nil {
		t.Fatal("tampered query accepted")
	}
	// another path
	if err := s.Verify("/api/stream/transcode", u.Query()); err == nil {
		t.Fatal("signature reused on another path")
	}
	// expired
	s.now = func() time.Time { return time.Now().Add(2 * time.Hour) }
	if err := s.Verify(u.Path, u.Query()); err == nil {
		t.Fatal("expired signature accepted")
	}
	// another secret
	other := NewSigner([]byte("ffffffffffffffffffffffffffffffff"), time.Hour)
	if err := other.Verify(u.Path, u.Query()); err == nil {
		t.Fatal("signature from another key accepted")
	}
}

func TestDescribe(t *testing.T) {
	s := NewSigner([]byte("0123456789abcdef0123456789abcdef"), time.Hour)
	opts := DescribeOptions{VideoID: "tt0944947:1:2", TorrentEnabled: true, TranscodeEnabled: true}

	pb := s.Describe(stremio.Stream{InfoHash: "C9E15763F722F23E98A29DECDFAE341B98D53056"}, opts)
	if pb.Kind != KindTorrent || !strings.HasPrefix(pb.URL, "/api/stream/torrent/c9e15763f722f23e98a29decdfae341b98d53056/-1?") {
		t.Fatalf("torrent playback = %+v", pb)
	}
	if !strings.Contains(pb.URL, "s=1") || !strings.Contains(pb.URL, "e=2") {
		t.Errorf("season/episode missing in %s", pb.URL)
	}
	if pb.TranscodeURL == "" {
		t.Error("transcode URL missing")
	}

	pb = s.Describe(stremio.Stream{URL: "https://cdn.example/movie.mp4"}, opts)
	if pb.Kind != KindHTTP || pb.URL != "https://cdn.example/movie.mp4" || !pb.WebReady {
		t.Errorf("direct http = %+v", pb)
	}
	pb = s.Describe(stremio.Stream{URL: "https://cdn.example/movie.mkv", BehaviorHints: stremio.StreamBehaviorHints{
		NotWebReady: true, ProxyHeaders: &stremio.ProxyHeaders{Request: map[string]string{"Referer": "https://x"}}}}, opts)
	if !strings.HasPrefix(pb.URL, "/api/stream/proxy?") {
		t.Errorf("proxied http = %+v", pb)
	}
	pb = s.Describe(stremio.Stream{URL: "https://cdn.example/live/index.m3u8"}, opts)
	if pb.Kind != KindHLS {
		t.Errorf("hls kind = %s", pb.Kind)
	}
	pb = s.Describe(stremio.Stream{YtID: "dQw4w9WgXcQ"}, opts)
	if pb.Kind != KindYouTube || pb.EmbedURL == "" {
		t.Errorf("youtube = %+v", pb)
	}
	pb = s.Describe(stremio.Stream{InfoHash: "c9e15763f722f23e98a29decdfae341b98d53056"}, DescribeOptions{})
	if pb.URL != "" || pb.Reason == "" {
		t.Errorf("torrent disabled = %+v", pb)
	}
}

func TestSRTToVTT(t *testing.T) {
	srt := "1\r\n00:00:01,000 --> 00:00:02,500\r\nOlá <i>mundo</i>\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nSegunda linha\r\n"
	vtt, err := ToVTT([]byte(srt))
	if err != nil {
		t.Fatal(err)
	}
	out := string(vtt)
	if !strings.HasPrefix(out, "WEBVTT") || !strings.Contains(out, "00:00:01.000 --> 00:00:02.500") || !strings.Contains(out, "Olá") {
		t.Fatalf("unexpected VTT:\n%s", out)
	}
}

func TestASSToVTT(t *testing.T) {
	ass := `[Script Info]
Title: test

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,{\i1}Olá{\i0}\Nmundo
`
	vtt, err := ToVTT([]byte(ass))
	if err != nil {
		t.Fatal(err)
	}
	out := string(vtt)
	if !strings.Contains(out, "00:00:01.000 --> 00:00:02.500") || !strings.Contains(out, "mundo") || strings.Contains(out, `{\i1}`) {
		t.Fatalf("unexpected VTT:\n%s", out)
	}
}

func TestDecodeLatin1(t *testing.T) {
	// "ação" in Windows-1252
	got := DecodeText([]byte{'a', 0xe7, 0xe3, 'o'})
	if got != "ação" {
		t.Fatalf("DecodeText = %q", got)
	}
}

func TestShiftVTT(t *testing.T) {
	in := []byte("WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nx\n")
	out := string(ShiftVTT(in, 1500))
	if !strings.Contains(out, "00:00:02.500 --> 00:00:03.500") {
		t.Fatalf("ShiftVTT:\n%s", out)
	}
}

func TestOpenSubtitlesHash(t *testing.T) {
	data := bytes.Repeat([]byte{1}, 200*1024)
	h, err := OpenSubtitlesHash(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	if len(h) != 16 {
		t.Fatalf("hash %q should have 16 hex chars", h)
	}
	if _, err := OpenSubtitlesHash(bytes.NewReader([]byte{1, 2}), 2); err == nil {
		t.Fatal("tiny file should fail")
	}
}
