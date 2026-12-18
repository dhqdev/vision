package streaming

import (
	"bytes"
	"compress/gzip"
	"context"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf16"
	"unicode/utf8"

	"golang.org/x/text/encoding/charmap"

	"github.com/dhqdev/vision/backend/internal/version"
)

// SubtitleConverter downloads subtitles and converts them to WebVTT, the only
// format HTML5 <track> supports. It also fixes encodings: many Portuguese
// subtitles are Windows-1252 / ISO-8859-1, which browsers render as mojibake.
type SubtitleConverter struct {
	client *http.Client
}

// NewSubtitleConverter creates the converter.
func NewSubtitleConverter(client *http.Client) *SubtitleConverter {
	return &SubtitleConverter{client: client}
}

// ServeHTTP converts the (verified) ?from= URL. Optional &offset=ms shifts cues.
func (c *SubtitleConverter) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	from := r.URL.Query().Get("from")
	if from == "" {
		http.Error(w, "missing from", http.StatusBadRequest)
		return
	}
	offset, _ := strconv.ParseInt(r.URL.Query().Get("offset"), 10, 64)
	raw, err := c.fetch(r.Context(), from)
	if err != nil {
		http.Error(w, "could not download subtitle", http.StatusBadGateway)
		return
	}
	vtt, err := ToVTT(raw)
	if err != nil {
		http.Error(w, err.Error(), http.StatusUnprocessableEntity)
		return
	}
	if offset != 0 {
		vtt = ShiftVTT(vtt, offset)
	}
	w.Header().Set("Content-Type", "text/vtt; charset=utf-8")
	w.Header().Set("Cache-Control", "private, max-age=3600")
	_, _ = w.Write(vtt)
}

func (c *SubtitleConverter) fetch(ctx context.Context, u string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", version.UserAgent())
	resp, err := c.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	return io.ReadAll(io.LimitReader(resp.Body, 10<<20))
}

// DecodeText returns UTF-8 text from raw subtitle bytes (gzip, BOMs, UTF-16
// and legacy Windows-1252 are handled).
func DecodeText(b []byte) string {
	if len(b) > 2 && b[0] == 0x1f && b[1] == 0x8b {
		if zr, err := gzip.NewReader(bytes.NewReader(b)); err == nil {
			if d, err := io.ReadAll(io.LimitReader(zr, 20<<20)); err == nil {
				b = d
			}
		}
	}
	switch {
	case bytes.HasPrefix(b, []byte{0xEF, 0xBB, 0xBF}):
		return string(b[3:])
	case bytes.HasPrefix(b, []byte{0xFF, 0xFE}):
		return decodeUTF16(b[2:], false)
	case bytes.HasPrefix(b, []byte{0xFE, 0xFF}):
		return decodeUTF16(b[2:], true)
	}
	if utf8.Valid(b) {
		return string(b)
	}
	s, err := charmap.Windows1252.NewDecoder().Bytes(b)
	if err != nil {
		return strings.ToValidUTF8(string(b), "\uFFFD")
	}
	return string(s)
}

func decodeUTF16(b []byte, bigEndian bool) string {
	u := make([]uint16, 0, len(b)/2)
	for i := 0; i+1 < len(b); i += 2 {
		if bigEndian {
			u = append(u, uint16(b[i])<<8|uint16(b[i+1]))
		} else {
			u = append(u, uint16(b[i+1])<<8|uint16(b[i]))
		}
	}
	return string(utf16.Decode(u))
}

var (
	srtTime    = regexp.MustCompile(`(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})`)
	assTags    = regexp.MustCompile(`\{[^}]*\}`)
	srtPosTags = regexp.MustCompile(`\{\\an?\d\}`)
)

// ToVTT converts SRT, ASS/SSA or VTT input to WebVTT.
func ToVTT(raw []byte) ([]byte, error) {
	text := strings.ReplaceAll(strings.ReplaceAll(DecodeText(raw), "\r\n", "\n"), "\r", "\n")
	trimmed := strings.TrimSpace(text)
	switch {
	case trimmed == "":
		return nil, fmt.Errorf("empty subtitle")
	case strings.HasPrefix(trimmed, "WEBVTT"):
		return []byte(trimmed + "\n"), nil
	case strings.Contains(trimmed, "[Script Info]") || strings.Contains(trimmed, "[Events]"):
		return assToVTT(trimmed)
	}
	return srtToVTT(trimmed)
}

func srtToVTT(text string) ([]byte, error) {
	var out strings.Builder
	out.WriteString("WEBVTT\n\n")
	cues := 0
	for _, block := range regexp.MustCompile(`\n\s*\n`).Split(text, -1) {
		lines := strings.Split(strings.TrimSpace(block), "\n")
		ti := -1
		for i, l := range lines {
			if strings.Contains(l, "-->") {
				ti = i
				break
			}
		}
		if ti < 0 || ti+1 > len(lines) {
			continue
		}
		parts := strings.SplitN(lines[ti], "-->", 2)
		start, ok1 := normalizeTime(parts[0])
		end, ok2 := normalizeTime(parts[1])
		if !ok1 || !ok2 {
			continue
		}
		out.WriteString(start + " --> " + end + "\n")
		for _, l := range lines[ti+1:] {
			out.WriteString(srtPosTags.ReplaceAllString(l, "") + "\n")
		}
		out.WriteString("\n")
		cues++
	}
	if cues == 0 {
		return nil, fmt.Errorf("unrecognized subtitle format")
	}
	return []byte(out.String()), nil
}

func normalizeTime(s string) (string, bool) {
	m := srtTime.FindStringSubmatch(strings.TrimSpace(s))
	if m == nil {
		return "", false
	}
	h, _ := strconv.Atoi(m[1])
	ms := m[4]
	for len(ms) < 3 {
		ms += "0"
	}
	return fmt.Sprintf("%02d:%s:%s.%s", h, m[2], m[3], ms), true
}

func assToVTT(text string) ([]byte, error) {
	var out strings.Builder
	out.WriteString("WEBVTT\n\n")
	format := []string{}
	inEvents := false
	cues := 0
	for _, line := range strings.Split(text, "\n") {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "[") {
			inEvents = strings.EqualFold(line, "[Events]")
			continue
		}
		if !inEvents {
			continue
		}
		if strings.HasPrefix(line, "Format:") {
			format = nil
			for _, f := range strings.Split(strings.TrimPrefix(line, "Format:"), ",") {
				format = append(format, strings.ToLower(strings.TrimSpace(f)))
			}
			continue
		}
		if !strings.HasPrefix(line, "Dialogue:") || len(format) == 0 {
			continue
		}
		fields := strings.SplitN(strings.TrimPrefix(line, "Dialogue:"), ",", len(format))
		get := func(name string) string {
			for i, f := range format {
				if f == name && i < len(fields) {
					return strings.TrimSpace(fields[i])
				}
			}
			return ""
		}
		start, ok1 := assTime(get("start"))
		end, ok2 := assTime(get("end"))
		if !ok1 || !ok2 {
			continue
		}
		body := assTags.ReplaceAllString(get("text"), "")
		body = strings.NewReplacer(`\N`, "\n", `\n`, "\n", `\h`, " ").Replace(body)
		if strings.TrimSpace(body) == "" {
			continue
		}
		out.WriteString(start + " --> " + end + "\n" + body + "\n\n")
		cues++
	}
	if cues == 0 {
		return nil, fmt.Errorf("no dialogue found in ASS subtitle")
	}
	return []byte(out.String()), nil
}

func assTime(s string) (string, bool) {
	// H:MM:SS.cc
	parts := strings.Split(s, ":")
	if len(parts) != 3 {
		return "", false
	}
	h, err1 := strconv.Atoi(parts[0])
	m, err2 := strconv.Atoi(parts[1])
	sec, err3 := strconv.ParseFloat(parts[2], 64)
	if err1 != nil || err2 != nil || err3 != nil {
		return "", false
	}
	return formatMs(int64((float64(h*3600+m*60)+sec)*1000 + 0.5)), true
}

func formatMs(ms int64) string {
	if ms < 0 {
		ms = 0
	}
	return fmt.Sprintf("%02d:%02d:%02d.%03d", ms/3600000, ms/60000%60, ms/1000%60, ms%1000)
}

var vttTime = regexp.MustCompile(`(\d{2,}):(\d{2}):(\d{2})\.(\d{3})`)

// ShiftVTT moves every cue by offsetMs (negative = earlier).
func ShiftVTT(vtt []byte, offsetMs int64) []byte {
	lines := strings.Split(string(vtt), "\n")
	for i, l := range lines {
		if !strings.Contains(l, "-->") {
			continue
		}
		lines[i] = vttTime.ReplaceAllStringFunc(l, func(t string) string {
			m := vttTime.FindStringSubmatch(t)
			h, _ := strconv.ParseInt(m[1], 10, 64)
			mi, _ := strconv.ParseInt(m[2], 10, 64)
			s, _ := strconv.ParseInt(m[3], 10, 64)
			ms, _ := strconv.ParseInt(m[4], 10, 64)
			return formatMs(((h*60+mi)*60+s)*1000 + ms + offsetMs)
		})
	}
	return []byte(strings.Join(lines, "\n"))
}
