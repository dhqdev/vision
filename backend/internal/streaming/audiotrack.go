package streaming

import (
	"cmp"
	"regexp"
	"slices"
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

// Archive audio ---------------------------------------------------------------

// AudioOriginal stands for the title's own audio when the file does not say
// which language it is.
const AudioOriginal = "original"

// maxArchiveAudio is how many audio tracks a video keeps in the archive.
const maxArchiveAudio = 3

// archiveTrack is an audio track the archive keeps.
type archiveTrack struct {
	n    int    // index among the audio tracks of the source
	code string // "pt", "en"... or AudioOriginal
	tag  string // language written in the file (ISO 639-2)
	copy bool   // goes as it is
}

// archiveAudio chooses the audio tracks the archive keeps, in the order they
// go in the file (browsers and TVs play the first one): Portuguese, the
// title's own, and one more. Of each language, the default track or the first
// one, never commentary. original is the title's language, when known; dubbed
// says the source has Portuguese audio, for the tracks that do not say.
func archiveAudio(probe *ProbeResult, original string, dubbed bool) []archiveTrack {
	original = langCode(original)
	type found struct {
		archiveTrack
		def bool
	}
	var list, extra []found
	n := -1
	for _, s := range probe.Streams {
		if s.Type != "audio" {
			continue
		}
		n++
		f := found{archiveTrack{n: n, code: langCode(s.Language), copy: s.Codec == "aac" || s.Codec == "mp3"}, s.Default}
		f.tag = fileLang(f.code)
		if reTitleExtra.MatchString(s.Title) {
			extra = append(extra, f)
		} else {
			list = append(list, f)
		}
	}
	if len(list) == 0 && len(extra) > 0 {
		list = extra[:1]
	}
	pt, other := false, false // languages the tracks say
	for _, f := range list {
		pt = pt || f.code == "pt"
		other = other || f.code != "" && f.code != "pt"
	}
	// The tracks that do not say: the dub first when the source promises one,
	// then the original audio, as Brazilian releases have them. Only a single
	// track is written down as such: with more, it is a good guess, no more.
	var kept []found
	for _, f := range list {
		if f.code == "" {
			switch {
			case dubbed && !pt:
				f.code, pt = "pt", true
			case !other:
				f.code, other = cmp.Or(original, AudioOriginal), true
			default:
				continue
			}
			if len(list) == 1 {
				f.tag = fileLang(f.code)
			}
		}
		if i := slices.IndexFunc(kept, func(k found) bool { return k.code == f.code }); i >= 0 {
			if f.def && !kept[i].def {
				kept[i] = f
			}
			continue
		}
		kept = append(kept, f)
	}
	if original == "" { // not known: not the dub, the default track before English
		for _, want := range []func(f found) bool{
			func(f found) bool { return f.def && f.code != "pt" },
			func(f found) bool { return f.code == "en" },
		} {
			if i := slices.IndexFunc(kept, want); i >= 0 {
				original = kept[i].code
				break
			}
		}
	}
	rank := func(f found) int {
		switch f.code {
		case "pt":
			return 0
		case original, AudioOriginal:
			return 1
		}
		return 2
	}
	slices.SortStableFunc(kept, func(a, b found) int { return cmp.Compare(rank(a), rank(b)) })
	var out []archiveTrack
	for _, f := range kept[:min(len(kept), maxArchiveAudio)] {
		out = append(out, f.archiveTrack)
	}
	return out
}

// FirstAudio is the language of the first audio track of a file: a short code,
// AudioOriginal when the track does not say it, "" when there is no audio.
func (p *ProbeResult) FirstAudio() string {
	for _, s := range p.Streams {
		if s.Type == "audio" {
			return cmp.Or(langCode(s.Language), AudioOriginal)
		}
	}
	return ""
}

// longLang are the codes MP4 files carry (ISO 639-2), by the short ones.
var longLang = map[string]string{
	"pt": "por", "en": "eng", "es": "spa", "fr": "fra", "de": "deu", "it": "ita", "ja": "jpn", "ko": "kor", "zh": "zho",
	"ru": "rus", "ar": "ara", "hi": "hin", "tr": "tur", "pl": "pol", "nl": "nld", "sv": "swe", "da": "dan", "no": "nor",
	"fi": "fin", "el": "ell", "he": "heb", "th": "tha", "uk": "ukr", "cs": "ces", "hu": "hun", "ro": "ron", "id": "ind",
	"vi": "vie", "ta": "tam", "te": "tel", "fa": "fas",
}

var reLongLang = regexp.MustCompile(`^[a-z]{3}$`)

func fileLang(code string) string {
	if l, ok := longLang[code]; ok {
		return l
	}
	if reLongLang.MatchString(code) {
		return code
	}
	return "und"
}
