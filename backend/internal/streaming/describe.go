package streaming

import (
	"net/url"
	"path"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"

	"github.com/dhqdev/vision/backend/internal/stremio"
)

// Playback kinds.
const (
	KindHTTP        = "http"
	KindHLS         = "hls"
	KindTorrent     = "torrent"
	KindYouTube     = "youtube"
	KindExternal    = "external"
	KindUnsupported = "unsupported"
)

// Playback tells a client how to play a stream through Vision.
type Playback struct {
	Kind         string   `json:"kind"`
	URL          string   `json:"url,omitempty"`          // preferred URL for an HTML5 player
	DirectURL    string   `json:"directUrl,omitempty"`    // original URL (http/hls)
	ProxyURL     string   `json:"proxyUrl,omitempty"`     // through Vision's proxy (headers applied, CORS-safe)
	TranscodeURL string   `json:"transcodeUrl,omitempty"` // fragmented MP4 via ffmpeg (seek with &t=seconds)
	ProbeURL     string   `json:"probeUrl,omitempty"`     // ffprobe JSON
	HLSURL       string   `json:"hlsUrl,omitempty"`       // starts an HLS session via ffmpeg (Safari, iPhone)
	ExternalURL  string   `json:"externalUrl,omitempty"`
	EmbedURL     string   `json:"embedUrl,omitempty"`
	InfoHash     string   `json:"infoHash,omitempty"`
	FileIdx      *int     `json:"fileIdx,omitempty"`
	Trackers     []string `json:"trackers,omitempty"`
	WebReady     bool     `json:"webReady"`
	Reason       string   `json:"reason,omitempty"`
}

// Info is metadata parsed from the stream's name/title/description.
type Info struct {
	Quality    string   `json:"quality,omitempty"`
	Resolution int      `json:"resolution,omitempty"`
	HDR        []string `json:"hdr,omitempty"`
	Codec      string   `json:"codec,omitempty"`
	Audio      []string `json:"audio,omitempty"`
	Size       int64    `json:"size,omitempty"`
	Seeders    int      `json:"seeders,omitempty"`
	Cached     bool     `json:"cached,omitempty"`
	Debrid     string   `json:"debrid,omitempty"`
	Languages  []string `json:"languages,omitempty"`
	Dual       bool     `json:"dual,omitempty"` // "dual áudio": two audio tracks (in Brazil, Portuguese + original)
	Provider   string   `json:"provider,omitempty"`
	Filename   string   `json:"filename,omitempty"`
}

// DescribeOptions configures Describe.
type DescribeOptions struct {
	VideoID          string
	TorrentEnabled   bool
	TranscodeEnabled bool
}

// Describe computes how to play a stream and signs the URLs Vision serves.
func (s *Signer) Describe(st stremio.Stream, o DescribeOptions) Playback {
	switch {
	case st.InfoHash != "":
		return s.describeTorrent(strings.ToLower(st.InfoHash), st.FileIdx, st.Sources, st, o)
	case strings.HasPrefix(st.URL, TelegramPrefix):
		return s.describeTelegram(st.URL, o)
	case strings.HasPrefix(strings.ToLower(st.URL), "magnet:"):
		ih, trackers := ParseMagnet(st.URL)
		if ih == "" {
			return Playback{Kind: KindUnsupported, Reason: "invalid magnet link"}
		}
		return s.describeTorrent(ih, st.FileIdx, trackers, st, o)
	case st.URL != "":
		return s.describeURL(st, o)
	case st.YtID != "":
		id := url.PathEscape(st.YtID)
		return Playback{Kind: KindYouTube, ExternalURL: "https://www.youtube.com/watch?v=" + id,
			EmbedURL: "https://www.youtube-nocookie.com/embed/" + id + "?autoplay=1", WebReady: true}
	case st.ExternalURL != "":
		return Playback{Kind: KindExternal, ExternalURL: st.ExternalURL}
	case st.NzbURL != "":
		return Playback{Kind: KindUnsupported, Reason: "usenet (nzb) streams are not supported"}
	}
	return Playback{Kind: KindUnsupported, Reason: "unknown stream source"}
}

// TelegramPrefix marks a stream archived in Vision's Telegram channel
// ("vision-telegram:<id>", or "<id>:<n>" for its audio track n first): it
// plays from /api/stream/telegram/<id>.
const TelegramPrefix = "vision-telegram:"

// TelegramURL names an archived video and which of its audio tracks plays.
func TelegramURL(id int64, audio int) string {
	u := TelegramPrefix + strconv.FormatInt(id, 10)
	if audio > 0 {
		u += ":" + strconv.Itoa(audio)
	}
	return u
}

// ParseTelegramURL reads what TelegramURL writes.
func ParseTelegramURL(u string) (id int64, audio int, ok bool) {
	rest, ok := strings.CutPrefix(u, TelegramPrefix)
	if !ok {
		return 0, 0, false
	}
	rest, track, has := strings.Cut(rest, ":")
	id, err := strconv.ParseInt(rest, 10, 64)
	if err == nil && has {
		audio, err = strconv.Atoi(track)
	}
	return id, audio, err == nil && id > 0 && audio >= 0
}

func (s *Signer) describeTelegram(link string, o DescribeOptions) Playback {
	id, audio, ok := ParseTelegramURL(link)
	if !ok {
		return Playback{Kind: KindUnsupported, Reason: "invalid archive id"}
	}
	q := url.Values{}
	if audio > 0 {
		q.Set("audio", strconv.Itoa(audio))
	}
	u := s.Sign("/api/stream/telegram/"+strconv.FormatInt(id, 10), q)
	pb := Playback{Kind: KindHTTP, URL: u, ProxyURL: u, DirectURL: u, WebReady: true}
	if o.TranscodeEnabled {
		pb.TranscodeURL = s.Sign("/api/stream/transcode", url.Values{"src": {u}})
		pb.ProbeURL = s.Sign("/api/stream/probe", url.Values{"src": {u}})
		pb.HLSURL = s.Sign("/api/stream/hls", url.Values{"src": {u}})
	}
	return pb
}

func (s *Signer) describeURL(st stremio.Stream, o DescribeOptions) Playback {
	u, err := url.Parse(st.URL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return Playback{Kind: KindUnsupported, Reason: "unsupported url scheme"}
	}
	pb := Playback{Kind: KindHTTP, DirectURL: st.URL}
	lowerPath := strings.ToLower(u.Path)
	if strings.HasSuffix(lowerPath, ".m3u8") || strings.Contains(lowerPath, ".m3u8") || strings.Contains(strings.ToLower(u.RawQuery), "m3u8") {
		pb.Kind = KindHLS
	}
	q := url.Values{"u": {st.URL}}
	if ph := st.BehaviorHints.ProxyHeaders; ph != nil {
		for _, k := range sortedKeys(ph.Request) {
			q.Add("h", k+":"+ph.Request[k])
		}
		for _, k := range sortedKeys(ph.Response) {
			q.Add("r", k+":"+ph.Response[k])
		}
	}
	pb.ProxyURL = s.Sign("/api/stream/proxy", q)
	name := st.BehaviorHints.Filename
	if name == "" {
		name = path.Base(u.Path)
	}
	ext := strings.ToLower(path.Ext(name))
	browserFormat := ext == ".mp4" || ext == ".m4v" || ext == ".webm" || ext == ".mov" || pb.Kind == KindHLS || ext == ""
	needsProxy := st.BehaviorHints.NotWebReady || st.BehaviorHints.ProxyHeaders != nil || u.Scheme == "http"
	pb.WebReady = browserFormat && !(st.BehaviorHints.NotWebReady && st.BehaviorHints.ProxyHeaders == nil && ext != "")
	if needsProxy {
		pb.URL = pb.ProxyURL
	} else {
		pb.URL = st.URL
	}
	if o.TranscodeEnabled && pb.Kind == KindHTTP {
		pb.TranscodeURL = s.Sign("/api/stream/transcode", url.Values{"src": {pb.ProxyURL}})
		pb.ProbeURL = s.Sign("/api/stream/probe", url.Values{"src": {pb.ProxyURL}})
		pb.HLSURL = s.Sign("/api/stream/hls", url.Values{"src": {pb.ProxyURL}})
	}
	return pb
}

func (s *Signer) describeTorrent(ih string, fileIdx *int, sources []string, st stremio.Stream, o DescribeOptions) Playback {
	if !validInfoHash(ih) {
		return Playback{Kind: KindUnsupported, Reason: "invalid info hash"}
	}
	trackers := TrackersFromSources(sources)
	pb := Playback{Kind: KindTorrent, InfoHash: ih, FileIdx: fileIdx, Trackers: trackers}
	if !o.TorrentEnabled {
		pb.Reason = "torrent streaming is disabled on this server"
		return pb
	}
	idx := "-1"
	if fileIdx != nil && *fileIdx >= 0 {
		idx = strconv.Itoa(*fileIdx)
	}
	q := url.Values{}
	for _, t := range trackers {
		q.Add("tr", t)
	}
	if fileIdx == nil || *fileIdx < 0 {
		if season, episode := SeriesInfo(o.VideoID); episode > 0 {
			q.Set("s", strconv.Itoa(season))
			q.Set("e", strconv.Itoa(episode))
		}
	}
	pb.URL = s.Sign("/api/stream/torrent/"+ih+"/"+idx, q)
	name := st.BehaviorHints.Filename
	if name == "" {
		name = firstLine(st.Title + "\n" + st.Description)
	}
	ext := strings.ToLower(path.Ext(strings.TrimSpace(name)))
	pb.WebReady = ext == ".mp4" || ext == ".webm" || ext == ".m4v"
	if o.TranscodeEnabled {
		pb.TranscodeURL = s.Sign("/api/stream/transcode", url.Values{"src": {pb.URL}})
		pb.ProbeURL = s.Sign("/api/stream/probe", url.Values{"src": {pb.URL}})
		pb.HLSURL = s.Sign("/api/stream/hls", url.Values{"src": {pb.URL}})
	}
	return pb
}

var hexRe = regexp.MustCompile(`^[0-9a-f]{40}$`)

func validInfoHash(ih string) bool { return hexRe.MatchString(ih) }

// ParseMagnet extracts the hex info hash and trackers from a magnet URI.
func ParseMagnet(m string) (string, []string) {
	u, err := url.Parse(m)
	if err != nil || u.Scheme != "magnet" {
		return "", nil
	}
	q := u.Query()
	ih := ""
	for _, xt := range q["xt"] {
		if strings.HasPrefix(strings.ToLower(xt), "urn:btih:") {
			ih = NormalizeInfoHash(xt[len("urn:btih:"):])
		}
	}
	return ih, q["tr"]
}

// NormalizeInfoHash accepts hex (40) or base32 (32) hashes and returns lower hex.
func NormalizeInfoHash(h string) string {
	h = strings.TrimSpace(h)
	if len(h) == 40 {
		h = strings.ToLower(h)
		if validInfoHash(h) {
			return h
		}
		return ""
	}
	if len(h) == 32 {
		const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
		var bits uint64
		var nbits uint
		var out []byte
		for _, c := range strings.ToUpper(h) {
			v := strings.IndexRune(alphabet, c)
			if v < 0 {
				return ""
			}
			bits = bits<<5 | uint64(v)
			nbits += 5
			if nbits >= 8 {
				out = append(out, byte(bits>>(nbits-8)))
				nbits -= 8
			}
		}
		const hexd = "0123456789abcdef"
		var sb strings.Builder
		for _, b := range out {
			sb.WriteByte(hexd[b>>4])
			sb.WriteByte(hexd[b&15])
		}
		return sb.String()
	}
	return ""
}

// TrackersFromSources converts stream.sources ("tracker:udp://...", "dht:...")
// to tracker URLs.
func TrackersFromSources(sources []string) []string {
	out := []string{}
	seen := map[string]bool{}
	for _, s := range sources {
		t := s
		if strings.HasPrefix(s, "dht:") {
			continue
		}
		t = strings.TrimPrefix(t, "tracker:")
		if !(strings.HasPrefix(t, "udp://") || strings.HasPrefix(t, "http://") || strings.HasPrefix(t, "https://")) || seen[t] {
			continue
		}
		seen[t] = true
		out = append(out, t)
	}
	return out
}

// Parsing helpers -------------------------------------------------------------

var (
	reRes      = regexp.MustCompile(`(?i)\b(2160|1440|1080|720|576|480|360|240)[pi]\b`)
	re4K       = regexp.MustCompile(`(?i)\b(4k|uhd)\b`)
	reSize     = regexp.MustCompile(`(?i)(\d+(?:[.,]\d+)?)\s*(TB|GB|MB|KB|TiB|GiB|MiB|KiB)\b`)
	reSeeders  = regexp.MustCompile(`(?:👤|seeders?:?|seeds?:?|🌱)\s*(\d+)`)
	reProvider = regexp.MustCompile(`⚙️\s*([^\n👤💾🌐]+)`)
	reHDR      = regexp.MustCompile(`(?i)\b(HDR10\+|HDR10|HDR|DV|DoVi|Dolby[ .]?Vision|HLG)\b`)
	reCodec    = regexp.MustCompile(`(?i)\b(x265|h\.?265|hevc|x264|h\.?264|avc|av1|vp9|xvid)\b`)
	reAudio    = regexp.MustCompile(`(?i)\b(atmos|truehd|dts[- ]?hd(?:[ .]?ma)?|dts[- ]?x|dts|ddp?[ .]?5[ .]1|eac3|e-ac-3|ac3|aac|opus|flac|7\.1|5\.1|2\.0)\b`)
	reCached   = regexp.MustCompile(`(?i)\[(RD|AD|PM|TB|DL|ED|OC|PKP|DB)\+\]|⚡|\binstant\b|\bcached\b`)
	reDual     = regexp.MustCompile(`(?i)\bdual(?:[ .-]?[áa]udio)?\b`)
	reDebrid   = regexp.MustCompile(`\[(RD|AD|PM|TB|DL|ED|OC|PKP|DB)[+ ]?(?:download)?\]`)
)

var langFlags = map[string]string{
	"🇧🇷": "pt-BR", "🇵🇹": "pt", "🇺🇸": "en", "🇬🇧": "en", "🇪🇸": "es", "🇲🇽": "es-MX", "🇫🇷": "fr",
	"🇩🇪": "de", "🇮🇹": "it", "🇯🇵": "ja", "🇰🇷": "ko", "🇷🇺": "ru", "🇨🇳": "zh", "🇮🇳": "hi",
}

var langWords = []struct {
	re   *regexp.Regexp
	lang string
}{
	{regexp.MustCompile(`(?i)\b(dublado|dublagem|pt[-_ .]?br|portugu[eê]s|nacional)\b`), "pt-BR"},
	{regexp.MustCompile(`(?i)\b(legendado)\b`), "pt-BR-sub"},
	{regexp.MustCompile(`(?i)\b(latino|castellano|spanish|espa[ñn]ol)\b`), "es"},
	{regexp.MustCompile(`(?i)\b(multi)\b`), "multi"},
	{regexp.MustCompile(`(?i)\b(hindi|tamil|telugu)\b`), "hi"},
	{regexp.MustCompile(`(?i)\b(japanese|jap)\b`), "ja"},
	{regexp.MustCompile(`(?i)\b(korean)\b`), "ko"},
}

// ParseInfo extracts quality, size, seeders, languages... from a stream.
func ParseInfo(st stremio.Stream) Info {
	text := st.Name + "\n" + st.Title + "\n" + st.Description + "\n" + st.BehaviorHints.Filename
	var in Info
	if m := reRes.FindStringSubmatch(text); m != nil {
		in.Resolution, _ = strconv.Atoi(m[1])
	} else if re4K.MatchString(text) {
		in.Resolution = 2160
	}
	switch {
	case in.Resolution >= 2160:
		in.Quality = "4K"
	case in.Resolution > 0:
		in.Quality = strconv.Itoa(in.Resolution) + "p"
	}
	if st.BehaviorHints.VideoSize > 0 {
		in.Size = st.BehaviorHints.VideoSize
	} else if m := reSize.FindStringSubmatch(text); m != nil {
		in.Size = parseSize(m[1], m[2])
	}
	if m := reSeeders.FindStringSubmatch(text); m != nil {
		in.Seeders, _ = strconv.Atoi(m[1])
	}
	if m := reProvider.FindStringSubmatch(text); m != nil {
		in.Provider = strings.TrimSpace(m[1])
	}
	in.HDR = uniqueUpper(reHDR.FindAllString(text, -1))
	if m := reCodec.FindString(text); m != "" {
		in.Codec = normalizeCodec(m)
	}
	in.Audio = uniqueUpper(reAudio.FindAllString(text, -1))
	in.Cached = reCached.MatchString(st.Name)
	if m := reDebrid.FindStringSubmatch(st.Name); m != nil {
		in.Debrid = m[1]
	}
	seen := map[string]bool{}
	for flag, lang := range langFlags {
		if strings.Contains(text, flag) && !seen[lang] {
			seen[lang] = true
			in.Languages = append(in.Languages, lang)
		}
	}
	for _, lw := range langWords {
		if lw.re.MatchString(text) && !seen[lw.lang] {
			seen[lw.lang] = true
			in.Languages = append(in.Languages, lw.lang)
		}
	}
	sort.Strings(in.Languages)
	in.Dual = reDual.MatchString(text)
	in.Filename = st.BehaviorHints.Filename
	return in
}

// Dubbed tells whether the release has Portuguese audio: it says so, or it is
// "dual áudio" and nothing points to another pair of languages (Hindi/English
// releases also say "dual").
func (in Info) Dubbed() bool {
	if slices.Contains(in.Languages, "pt-BR") {
		return true
	}
	return in.Dual && !slices.ContainsFunc(in.Languages, func(l string) bool {
		return l != "en" && l != "pt" && l != "pt-BR-sub" && l != "multi"
	})
}

// FirstAudio guesses the language of the first audio track of a release by its
// name: "pt" for one only in Portuguese, AudioOriginal for one that names no
// language. "" when it takes opening the file (dual and multi-audio, dubs in
// other languages).
func (in Info) FirstAudio() string {
	other := slices.ContainsFunc(in.Languages, func(l string) bool { return l != "pt-BR" && l != "pt-BR-sub" })
	switch {
	case in.Dual || other:
		return ""
	case in.Dubbed():
		return "pt"
	}
	return AudioOriginal
}

func parseSize(num, unit string) int64 {
	f, err := strconv.ParseFloat(strings.ReplaceAll(num, ",", "."), 64)
	if err != nil {
		return 0
	}
	mult := map[string]float64{"TB": 1e12, "GB": 1e9, "MB": 1e6, "KB": 1e3, "TIB": 1 << 40, "GIB": 1 << 30, "MIB": 1 << 20, "KIB": 1 << 10}
	return int64(f * mult[strings.ToUpper(unit)])
}

func normalizeCodec(c string) string {
	switch strings.ToLower(strings.ReplaceAll(c, ".", "")) {
	case "x265", "h265", "hevc":
		return "HEVC"
	case "x264", "h264", "avc":
		return "H.264"
	case "av1":
		return "AV1"
	case "vp9":
		return "VP9"
	case "xvid":
		return "XviD"
	}
	return strings.ToUpper(c)
}

func uniqueUpper(in []string) []string {
	var out []string
	seen := map[string]bool{}
	for _, v := range in {
		u := strings.ToUpper(strings.TrimSpace(v))
		if !seen[u] {
			seen[u] = true
			out = append(out, u)
		}
	}
	return out
}

func sortedKeys(m map[string]string) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func firstLine(s string) string {
	for _, l := range strings.Split(s, "\n") {
		if l = strings.TrimSpace(l); l != "" {
			return l
		}
	}
	return ""
}
