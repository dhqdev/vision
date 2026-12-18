package streaming

import (
	"path"
	"regexp"
	"strconv"
	"strings"
)

// VideoExtensions are the file types considered playable media (same list as enginefs).
var VideoExtensions = map[string]bool{
	".mkv": true, ".avi": true, ".mp4": true, ".m4v": true, ".wmv": true, ".mov": true, ".mpg": true,
	".mpeg": true, ".ts": true, ".m2ts": true, ".webm": true, ".flv": true, ".ogv": true, ".3gp": true,
}

// SubtitleExtensions are subtitle files found inside torrents.
var SubtitleExtensions = map[string]bool{".srt": true, ".vtt": true, ".ass": true, ".ssa": true, ".sub": true}

// IsVideo reports whether the path looks like a video file.
func IsVideo(p string) bool { return VideoExtensions[strings.ToLower(path.Ext(p))] }

// ContentTypeFor returns a MIME type for a media file name.
func ContentTypeFor(name string) string {
	switch strings.ToLower(path.Ext(name)) {
	case ".mp4", ".m4v":
		return "video/mp4"
	case ".mkv":
		return "video/x-matroska"
	case ".webm":
		return "video/webm"
	case ".avi":
		return "video/x-msvideo"
	case ".mov":
		return "video/quicktime"
	case ".ts", ".m2ts":
		return "video/mp2t"
	case ".wmv":
		return "video/x-ms-wmv"
	case ".flv":
		return "video/x-flv"
	case ".mpg", ".mpeg":
		return "video/mpeg"
	case ".ogv":
		return "video/ogg"
	case ".srt":
		return "application/x-subrip"
	case ".vtt":
		return "text/vtt"
	}
	return "application/octet-stream"
}

var (
	reSxE      = regexp.MustCompile(`(?i)\bs(\d{1,2})[ ._-]?e(\d{1,3})(?:[ ._-]?-?e?(\d{1,3}))?`)
	reNxN      = regexp.MustCompile(`(?i)\b(\d{1,2})x(\d{2,3})\b`)
	reSeasonDr = regexp.MustCompile(`(?i)(?:season|temporada|saison|staffel|s)[ ._-]*(\d{1,2})\b`)
	reEpisode  = regexp.MustCompile(`(?i)(?:\b|_)(?:e|ep|episode|epis[oó]dio|episodio)[ ._-]*(\d{1,3})\b`)
	reAbsolute = regexp.MustCompile(`(?:^|[ ._\-\[])(\d{1,3})(?:v\d)?(?:[ ._\-\]]|$)`)
	reYearRes  = regexp.MustCompile(`(?i)^(?:19|20)\d{2}$|^(?:480|576|720|1080|2160)p?$`)
)

// EpisodeInfo is what could be parsed from a file path.
type EpisodeInfo struct {
	Season   int
	Episodes []int
}

// ParseEpisode extracts season/episode numbers from a torrent file path.
func ParseEpisode(p string) (EpisodeInfo, bool) {
	p = strings.ReplaceAll(p, "\\", "/")
	base := path.Base(p)
	if m := reSxE.FindStringSubmatch(base); m != nil {
		return episodeFromMatch(m), true
	}
	if m := reNxN.FindStringSubmatch(base); m != nil {
		s, _ := strconv.Atoi(m[1])
		e, _ := strconv.Atoi(m[2])
		return EpisodeInfo{Season: s, Episodes: []int{e}}, true
	}
	// Season in a directory ("Season 2/...", "S02/...") and episode in the file name.
	dir := path.Dir(p)
	season := 0
	for _, seg := range strings.Split(dir, "/") {
		if m := reSeasonDr.FindStringSubmatch(seg); m != nil {
			season, _ = strconv.Atoi(m[1])
		}
	}
	if season > 0 {
		if m := reEpisode.FindStringSubmatch(base); m != nil {
			e, _ := strconv.Atoi(m[1])
			return EpisodeInfo{Season: season, Episodes: []int{e}}, true
		}
		if e, ok := absoluteNumber(base); ok {
			return EpisodeInfo{Season: season, Episodes: []int{e}}, true
		}
	}
	return EpisodeInfo{}, false
}

func episodeFromMatch(m []string) EpisodeInfo {
	s, _ := strconv.Atoi(m[1])
	e1, _ := strconv.Atoi(m[2])
	info := EpisodeInfo{Season: s, Episodes: []int{e1}}
	if m[3] != "" {
		if e2, err := strconv.Atoi(m[3]); err == nil && e2 > e1 && e2-e1 < 10 {
			for e := e1 + 1; e <= e2; e++ {
				info.Episodes = append(info.Episodes, e)
			}
		}
	}
	return info
}

// absoluteNumber finds a bare episode number ("Show - 07.mkv", "[Group] Show 12 [1080p].mkv").
func absoluteNumber(base string) (int, bool) {
	name := strings.TrimSuffix(base, path.Ext(base))
	for _, m := range reAbsolute.FindAllStringSubmatch(name, -1) {
		if reYearRes.MatchString(m[1]) {
			continue
		}
		if n, err := strconv.Atoi(m[1]); err == nil && n > 0 {
			return n, true
		}
	}
	return 0, false
}

// TorrentFile is the minimal view of a file needed for selection.
type TorrentFile struct {
	Path   string
	Length int64
}

// GuessFileIdx picks the file to play, like enginefs' guessFileIdx: the
// largest video matching season/episode, else the largest video, else the
// largest file. Returns -1 for an empty list.
func GuessFileIdx(files []TorrentFile, season, episode int) int {
	best, bestSize := -1, int64(-1)
	pick := func(match func(i int) bool) int {
		best, bestSize = -1, -1
		for i, f := range files {
			if match(i) && f.Length > bestSize {
				best, bestSize = i, f.Length
			}
		}
		return best
	}
	isMedia := func(i int) bool { return IsVideo(files[i].Path) && !isSample(files[i].Path) }
	if season > 0 && episode > 0 {
		if i := pick(func(i int) bool {
			if !isMedia(i) {
				return false
			}
			info, ok := ParseEpisode(files[i].Path)
			if !ok || info.Season != season {
				return false
			}
			for _, e := range info.Episodes {
				if e == episode {
					return true
				}
			}
			return false
		}); i >= 0 {
			return i
		}
	}
	if i := pick(isMedia); i >= 0 {
		return i
	}
	if i := pick(func(i int) bool { return IsVideo(files[i].Path) }); i >= 0 {
		return i
	}
	return pick(func(int) bool { return true })
}

func isSample(p string) bool {
	l := strings.ToLower(p)
	return strings.Contains(l, "sample") || strings.Contains(l, "/extras/") || strings.Contains(l, "trailer")
}

// SeriesInfo parses "tt0944947:1:2" or "kitsu:123:5" style video ids.
func SeriesInfo(videoID string) (season, episode int) {
	parts := strings.Split(videoID, ":")
	switch {
	case len(parts) >= 3 && strings.HasPrefix(parts[0], "tt"):
		season, _ = strconv.Atoi(parts[len(parts)-2])
		episode, _ = strconv.Atoi(parts[len(parts)-1])
	case len(parts) == 3:
		// kitsu:ID:EPISODE (absolute numbering, season 1 by convention)
		episode, _ = strconv.Atoi(parts[2])
		season = 1
	}
	return
}
