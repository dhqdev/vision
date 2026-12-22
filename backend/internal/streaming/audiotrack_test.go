package streaming

import "testing"

func TestPickAudio(t *testing.T) {
	file := func(tracks ...ProbeStream) *ProbeResult {
		p := &ProbeResult{Streams: []ProbeStream{{Type: "video"}}}
		for _, s := range tracks {
			s.Type = "audio"
			s.Language = trackLanguage("audio", s.Language, s.Title)
			p.Streams = append(p.Streams, s)
		}
		return p
	}
	rusPor := file(ProbeStream{Language: "rus"}, ProbeStream{Language: "por", Default: true}, ProbeStream{Language: "eng"})
	cases := []struct {
		name       string
		probe      *ProbeResult
		lang, orig string
		want       int
	}{
		{"no language: the default track", rusPor, "", "", 1},
		{"portuguese", rusPor, "pt-BR", "en", 1},
		{"original known", rusPor, "original", "en", 2},
		{"original unknown: English before other dubs", rusPor, "original", "", 2},
		{"original not in the file: the default track", rusPor, "original", "ja", 1},
		{"another language", rusPor, "ru", "en", 0},
		{"a dub tagged as English by mistake", file(ProbeStream{Language: "eng"}, ProbeStream{Language: "eng", Title: "Português (Dublado)"}), "pt-BR", "en", 1},
		{"untagged tracks with names", file(ProbeStream{Title: "English 5.1"}, ProbeStream{Language: "und", Title: "Dublado PT-BR"}), "pt-BR", "en", 1},
		{"commentary comes last", file(ProbeStream{Language: "por"}, ProbeStream{Language: "eng", Title: "Commentary", Default: true}, ProbeStream{Language: "eng"}), "original", "en", 2},
		{"cantonese as TMDB writes it", file(ProbeStream{Language: "por"}, ProbeStream{Language: "chi"}), "original", "cn", 1},
		{"no probe", nil, "pt-BR", "en", 0},
	}
	for _, c := range cases {
		if got := PickAudio(c.probe, c.lang, c.orig); got != c.want {
			t.Errorf("%s: PickAudio = %d, want %d", c.name, got, c.want)
		}
	}
}
