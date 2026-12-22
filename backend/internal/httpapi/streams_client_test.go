package httpapi

import (
	"encoding/json"
	"slices"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/streaming"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

func TestAudioVersions(t *testing.T) {
	cases := []struct {
		name, title, addon, want string
	}{
		{"dublado", "Duna Parte 2 2024 1080p WEB-DL DUBLADO", "", audioDubbed},
		{"bandeira", "Dune.Part.Two.2024.1080p\n🇬🇧 / 🇧🇷", "", audioDubbed},
		{"dual br", "Dune.Part.Two.2024.1080p.WEB-DL.DUAL.5.1", "", audioDubbed},
		{"dual hindi", "Dune Part Two 2024 1080p Dual Audio Hindi English", "", audioSubbed},
		{"original", "Dune.Part.Two.2024.2160p.WEB-DL.DDP5.1.Atmos", "", audioSubbed},
		{"legendado", "Duna Parte 2 2024 1080p LEGENDADO", "", audioSubbed},
	}
	for _, c := range cases {
		info := streaming.ParseInfo(stremio.Stream{Title: c.title})
		if got := audioOf(info, c.addon); got != c.want {
			t.Errorf("%s: %q, want %q (languages %v)", c.name, got, c.want, info.Languages)
		}
	}
}

func TestStreamLabel(t *testing.T) {
	it := StreamItem{Info: streaming.Info{Resolution: 1080, Size: 2_100_000_000}, Audio: audioDubbed}
	if got := streamLabel(it, false); got != "Full HD · Dublado · 2,1 GB" {
		t.Fatalf("label = %q", got)
	}
	live := StreamItem{Info: streaming.Info{Resolution: 720}}
	if got := streamLabel(live, true); got != "HD" {
		t.Fatalf("live label = %q", got)
	}
	if got := streamLabel(StreamItem{}, true); got != "Ao vivo" {
		t.Fatalf("empty live label = %q", got)
	}
}

func TestAudioLanguages(t *testing.T) {
	cases := []struct {
		name, title, want string
	}{
		{"dublado", "Duna Parte 2 2024 1080p DUBLADO", "pt-BR"},
		{"original", "Dune.Part.Two.2024.2160p.WEB-DL.DDP5.1", "original"},
		{"espanhol", "Dune Part Two 2024 1080p Latino", "es"},
		{"bandeiras", "Dune.Part.Two.2024.1080p\n🇬🇧 / 🇮🇹", "it"},
		{"hindi", "Dune Part Two 2024 1080p Dual Audio Hindi English", "hi"},
		{"ingles", "Dune.Part.Two.2024.1080p\n🇬🇧", "en"},
	}
	for _, c := range cases {
		it := StreamItem{Info: streaming.ParseInfo(stremio.Stream{Title: c.title})}
		it.Audio = audioOf(it.Info, "")
		if got := langOf(it); got != c.want {
			t.Errorf("%s: %q, want %q (languages %v)", c.name, got, c.want, it.Info.Languages)
		}
	}
	items := []StreamItem{
		{Lang: "es", Playable: true, Score: 3},
		{Lang: "es", Playable: true, Score: 9},
		{Lang: "es", Playable: false, Score: 20},
		{Lang: "original", Playable: true, Score: 5},
	}
	if b := bestOfLang(items, "es"); b != 1 {
		t.Fatalf("bestOfLang = %d", b)
	}
	if !knownLang("fr") || knownLang("original") || knownLang("pt-BR") {
		t.Fatal("knownLang")
	}

	// A multi-audio release names every language; it serves French only when
	// no release made for French is there.
	multi := StreamItem{Info: streaming.ParseInfo(stremio.Stream{Title: "Film.2024.1080p\n🇬🇧 / 🇪🇸 / 🇫🇷 / 🇲🇽"}), Playable: true, Score: 50}
	multi.Audio = audioOf(multi.Info, "")
	multi.Lang, multi.Langs = langOf(multi), audioLangs(multi)
	if multi.Lang != "es" || !slices.Equal(multi.Langs, []string{"en", "es", "fr"}) {
		t.Fatalf("multi: lang %q langs %v", multi.Lang, multi.Langs)
	}
	dub := StreamItem{Info: streaming.ParseInfo(stremio.Stream{Title: "Filme 2024 1080p DUAL 5.1"}), Playable: true}
	dub.Audio = audioOf(dub.Info, "")
	if l := audioLangs(dub); len(l) == 0 || l[0] != "pt-BR" {
		t.Fatalf("dual langs %v", l)
	}
	only := StreamItem{Lang: "fr", Langs: []string{"fr"}, Playable: true, Score: 40}
	if b := bestOfLang([]StreamItem{multi, only}, "fr"); b != 1 {
		t.Fatalf("French: %d, want the French release", b)
	}
	if b := bestOfLang([]StreamItem{multi}, "fr"); b != 0 {
		t.Fatalf("French only in the multi-audio release: %d", b)
	}
	if !hasLang(multi, "fr") || hasLang(multi, "de") {
		t.Fatal("hasLang")
	}
}

// The Ref carries the stream and its audio; refs from before the audio still open.
func TestSealedRefCarriesAudio(t *testing.T) {
	s := &Server{Deps: Deps{Signer: streaming.NewSigner([]byte("test-secret-test-secret-test-secret!"), time.Hour)}}
	it := StreamItem{Addon: aggregator.AddonRef{Key: "k1"}, Stream: stremio.Stream{URL: "https://example.com/v.mp4", Title: "Filme"}, Audio: audioDubbed}
	ref := s.clientItem(it).Ref
	b, audio, ok := s.openRef(ref)
	if !ok || audio != audioDubbed {
		t.Fatalf("openRef = %s %q %v", b, audio, ok)
	}
	var st stremio.Stream
	if err := json.Unmarshal(b, &st); err != nil || st.URL != "https://example.com/v.mp4" || st.Title != "Filme" {
		t.Fatalf("stream = %s (%v)", b, err)
	}
	old, _ := json.Marshal(stremio.Stream{URL: "https://example.com/old.mp4"})
	b, audio, ok = s.openRef(s.Signer.Seal(old))
	if !ok || audio != "" || string(b) != string(old) {
		t.Fatalf("old ref = %s %q %v", b, audio, ok)
	}
	if _, _, ok := s.openRef("nao-e-um-ref"); ok {
		t.Fatal("forged ref opened")
	}
}
