package streaming

import (
	"regexp"
	"strings"
)

// AudioWish is the audio language asked for: "pt-BR", "original", "es"... and
// the title's own language (ISO 639-1), when it is known.
type AudioWish struct{ Lang, Original string }

// shortLang maps the codes found in files (ISO 639-2, regional variants) to
// the short code used by the app.
var shortLang = map[string]string{
	"por": "pt", "pob": "pt", "ptb": "pt", "bra": "pt", "eng": "en", "spa": "es", "spl": "es", "lat": "es",
	"fre": "fr", "fra": "fr", "ger": "de", "deu": "de", "ita": "it", "jpn": "ja", "kor": "ko",
	"chi": "zh", "zho": "zh", "cmn": "zh", "yue": "zh", "cn": "zh", "rus": "ru", "ara": "ar", "hin": "hi",
	"tur": "tr", "pol": "pl", "dut": "nl", "nld": "nl", "swe": "sv", "dan": "da", "nor": "no", "nob": "no", "nb": "no",
	"fin": "fi", "gre": "el", "ell": "el", "heb": "he", "tha": "th", "ukr": "uk", "cze": "cs", "ces": "cs",
	"hun": "hu", "rum": "ro", "ron": "ro", "ind": "id", "vie": "vi", "tam": "ta", "tel": "te", "per": "fa", "fas": "fa",
}

// langCode is the short code of a language tag, "" when it says nothing.
func langCode(tag string) string {
	base, _, _ := strings.Cut(strings.ReplaceAll(strings.ToLower(strings.TrimSpace(tag)), "_", "-"), "-")
	switch base {
	case "", "und", "mul", "zxx", "mis", "unk":
		return ""
	}
	if s, ok := shortLang[base]; ok {
		return s
	}
	return base
}

var (
	reTitlePT    = regexp.MustCompile(`(?i)(portugu|dublad|dublagem|\bpt[-_. ]?br\b|\bbrasil|\bbrazil)`)
	reTitleOther = []struct {
		re   *regexp.Regexp
		lang string
	}{
		{regexp.MustCompile(`(?i)(ingl[eê]s|english)`), "eng"},
		{regexp.MustCompile(`(?i)(espa[nñ]ol|spanish|castellano|latino|espanhol)`), "spa"},
		{regexp.MustCompile(`(?i)(japanese|japon[eê]s|日本)`), "jpn"},
		{regexp.MustCompile(`(?i)(fran[cç]ais|french|franc[eê]s)`), "fre"},
		{regexp.MustCompile(`(?i)(italian)`), "ita"},
		{regexp.MustCompile(`(?i)(russian|русск)`), "rus"},
	}
	// Commentary and audio description are never what the viewer means.
	reTitleExtra = regexp.MustCompile(`(?i)(comment|coment[aá]ri|descri[cçp]|narra[cç][aã]o)`)
)

// trackLanguage is the language of an audio track. The title wins when it
// says Portuguese (many dubs are tagged with the original language) and fills
// in a missing tag.
func trackLanguage(kind, tag, title string) string {
	if kind != "audio" {
		return tag
	}
	if reTitlePT.MatchString(title) && langCode(tag) != "pt" {
		return "por"
	}
	if langCode(tag) == "" {
		for _, t := range reTitleOther {
			if t.re.MatchString(title) {
				return t.lang
			}
		}
	}
	return tag
}

// PickAudio chooses the audio track (an index among the audio tracks) for a
// language. With no language, or when the file has no such track, it is the
// file's default one.
func PickAudio(probe *ProbeResult, lang, original string) int {
	def := defaultAudio(probe)
	if probe == nil || lang == "" {
		return def
	}
	want, orig := langCode(lang), langCode(original)
	if strings.EqualFold(lang, "original") {
		want = orig
	}
	best, bestScore := def, 0
	n := -1
	for _, s := range probe.Streams {
		if s.Type != "audio" {
			continue
		}
		n++
		code := langCode(s.Language)
		score := 0
		switch {
		case code == "":
			continue // the track does not say
		case want != "":
			if code != want {
				continue
			}
			score = 10
		default: // the original language is not known: not a dub, English first
			if code == "pt" {
				continue
			}
			score = 10
			if code == "en" {
				score += 2
			}
		}
		if s.Default {
			score += 3
		}
		if reTitleExtra.MatchString(s.Title) {
			score -= 8
		}
		if score > bestScore {
			best, bestScore = n, score
		}
	}
	return best
}
