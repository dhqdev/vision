package httpapi

import (
	"context"
	"errors"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/dhqdev/vision/backend/internal/streaming"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

func (s *Server) torrentsEnabled(w http.ResponseWriter, r *http.Request) bool {
	if s.Torrents == nil {
		writeError(w, r, http.StatusServiceUnavailable, "torrent_disabled", "torrent streaming is disabled on this server")
		return false
	}
	return true
}

// infoHashParam validates and normalizes the {infoHash} path value.
func infoHashParam(w http.ResponseWriter, r *http.Request) (string, bool) {
	ih := streaming.NormalizeInfoHash(r.PathValue("infoHash"))
	if len(ih) != 40 {
		badRequest(w, r, "infoHash must be a 40 character hex (or 32 character base32) BitTorrent v1 hash")
		return "", false
	}
	return ih, true
}

// torrentQuery reads fileIdx (path), trackers (tr) and season/episode (s, e).
func torrentQuery(r *http.Request) (fileIdx, season, episode int, trackers []string, err error) {
	fileIdx = -1
	if v := r.PathValue("fileIdx"); v != "" {
		if fileIdx, err = strconv.Atoi(v); err != nil || fileIdx < -1 {
			return 0, 0, 0, nil, strconv.ErrSyntax
		}
	}
	q := r.URL.Query()
	season, _ = strconv.Atoi(q.Get("s"))
	episode, _ = strconv.Atoi(q.Get("e"))
	trackers = streaming.TrackersFromSources(q["tr"])
	return fileIdx, season, episode, trackers, nil
}

// handleTorrentStream serves a file of a torrent (signed URL).
func (s *Server) handleTorrentStream(w http.ResponseWriter, r *http.Request) {
	if !s.torrentsEnabled(w, r) {
		return
	}
	ih, ok := infoHashParam(w, r)
	if !ok {
		return
	}
	idx, season, episode, trackers, err := torrentQuery(r)
	if err != nil {
		badRequest(w, r, "fileIdx must be an integer (-1 to guess)")
		return
	}
	s.Torrents.ServeFile(w, r, ih, idx, season, episode, trackers)
}

func (s *Server) handleTranscode(w http.ResponseWriter, r *http.Request) {
	if s.Transcoder == nil {
		writeError(w, r, http.StatusServiceUnavailable, "transcode_unavailable", "ffmpeg is not available on this server")
		return
	}
	s.Transcoder.ServeHTTP(w, r)
}

func (s *Server) handleProbe(w http.ResponseWriter, r *http.Request) {
	if s.Transcoder == nil {
		writeError(w, r, http.StatusServiceUnavailable, "transcode_unavailable", "ffmpeg is not available on this server")
		return
	}
	q := r.URL.Query()
	if q.Get("keyframes") == "1" {
		times, pictures, err := s.Transcoder.Keyframes(r.Context(), q.Get("src"))
		if err != nil {
			writeError(w, r, http.StatusBadGateway, "probe_failed", err.Error())
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"keyframes": times, "frames": pictures})
		return
	}
	if q.Has("frame") {
		s.handleFrame(w, r)
		return
	}
	res, err := s.Transcoder.Probe(r.Context(), q.Get("src"))
	if err != nil {
		writeError(w, r, http.StatusBadGateway, "probe_failed", err.Error())
		return
	}
	out := *res // the cached result is shared
	out.Picked = streaming.PickAudio(res, q.Get("lang"), q.Get("orig"))
	writeJSON(w, http.StatusOK, out)
}

// handleFrame answers with a small picture of the film at a point, for the box
// over the time bar of the TV.
func (s *Server) handleFrame(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	at, err := strconv.ParseFloat(q.Get("frame"), 64)
	if err != nil || math.IsNaN(at) || math.IsInf(at, 0) {
		badRequest(w, r, "frame must be a number of seconds")
		return
	}
	b, err := s.Transcoder.Frame(r.Context(), q.Get("src"), at, q.Get("near") == "1")
	switch {
	case err == nil:
		w.Header().Set("Content-Type", "image/jpeg")
		w.Header().Set("Content-Length", strconv.Itoa(len(b)))
		w.Header().Set("Cache-Control", "private, max-age=86400")
		_, _ = w.Write(b)
	case errors.Is(err, streaming.ErrNoFrame):
		writeError(w, r, http.StatusNotFound, "no_frame", err.Error())
	case r.Context().Err() != nil:
		// the box is already at another point
	default:
		writeError(w, r, http.StatusBadGateway, "frame_failed", err.Error())
	}
}

// handleHLSStart starts an HLS session (fragmented MP4 segments written by
// ffmpeg) for players that need byte ranges, such as Safari on the iPhone.
func (s *Server) handleHLSStart(w http.ResponseWriter, r *http.Request) {
	if s.Transcoder == nil {
		writeError(w, r, http.StatusServiceUnavailable, "transcode_unavailable", "ffmpeg is not available on this server")
		return
	}
	q := r.URL.Query()
	start, _ := strconv.ParseFloat(q.Get("t"), 64)
	if start < 0 || math.IsNaN(start) || math.IsInf(start, 0) {
		start = 0
	}
	audio := -1 // by language, else the file's default track
	if v := q.Get("audio"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n >= 0 && n <= 64 {
			audio = n
		}
	}
	res, err := s.Transcoder.StartHLS(r.Context(), q.Get("src"), start, audio, streaming.AudioWish{Lang: q.Get("lang"), Original: q.Get("orig")}, q.Get("replace"))
	switch {
	case err == nil:
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, http.StatusOK, res)
	case errors.Is(err, streaming.ErrHLSBusy):
		w.Header().Set("Retry-After", "5")
		writeError(w, r, http.StatusTooManyRequests, "transcode_busy", err.Error())
	case errors.Is(err, streaming.ErrHLSTimeout):
		writeError(w, r, http.StatusGatewayTimeout, "transcode_timeout", err.Error())
	case errors.Is(err, context.Canceled):
		// the player went away
	default:
		writeError(w, r, http.StatusBadGateway, "transcode_failed", err.Error())
	}
}

// handleHLSFile serves a session's playlist and segments. The random session
// id is the capability: Safari fetches them by relative URL.
func (s *Server) handleHLSFile(w http.ResponseWriter, r *http.Request) {
	if s.Transcoder == nil {
		http.NotFound(w, r)
		return
	}
	s.Transcoder.ServeHLSFile(w, r, r.PathValue("id"), r.PathValue("file"))
}

func (s *Server) handleHLSStop(w http.ResponseWriter, r *http.Request) {
	if s.Transcoder != nil {
		s.Transcoder.StopHLS(r.PathValue("id"))
	}
	w.WriteHeader(http.StatusNoContent)
}

// handleResolveStream describes any Stremio stream object (or a bare URL /
// magnet link) and returns signed playback URLs. Handy for testing streams
// that did not come from an add-on.
func (s *Server) handleResolveStream(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Stream  *stremio.Stream `json:"stream"`
		URL     string          `json:"url"`
		VideoID string          `json:"videoId"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	var st stremio.Stream
	switch {
	case in.Stream != nil:
		st = *in.Stream
	case strings.TrimSpace(in.URL) != "":
		raw := strings.TrimSpace(in.URL)
		if ih := streaming.NormalizeInfoHash(raw); len(ih) == 40 && !strings.Contains(raw, ":") {
			st.InfoHash = ih
		} else {
			st.URL = raw
		}
	default:
		badRequest(w, r, "stream or url is required")
		return
	}
	pb := s.Signer.Describe(st, streaming.DescribeOptions{VideoID: in.VideoID, TorrentEnabled: s.Torrents != nil, TranscodeEnabled: s.Transcoder != nil})
	writeJSON(w, http.StatusOK, map[string]any{"stream": st, "playback": pb, "info": streaming.ParseInfo(st)})
}

func (s *Server) handleListTorrents(w http.ResponseWriter, r *http.Request) {
	if !s.torrentsEnabled(w, r) {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"torrents": s.Torrents.List(), "listenPort": s.Torrents.ListenPort()})
}

func (s *Server) handleTorrentStats(w http.ResponseWriter, r *http.Request) {
	if !s.torrentsEnabled(w, r) {
		return
	}
	ih, ok := infoHashParam(w, r)
	if !ok {
		return
	}
	st, found := s.Torrents.Stats(ih)
	if !found {
		writeError(w, r, http.StatusNotFound, "not_found", "torrent is not active")
		return
	}
	writeJSON(w, http.StatusOK, st)
}

// handleInspectTorrent adds a torrent, waits for its metadata and returns the
// file list plus signed URLs for each video file.
func (s *Server) handleInspectTorrent(w http.ResponseWriter, r *http.Request) {
	if !s.torrentsEnabled(w, r) {
		return
	}
	ih, ok := infoHashParam(w, r)
	if !ok {
		return
	}
	var in struct {
		Trackers []string `json:"trackers"`
	}
	_ = readOptionalJSON(r, &in)
	trackers := streaming.TrackersFromSources(append(in.Trackers, r.URL.Query()["tr"]...))
	ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
	defer cancel()
	st, err := s.Torrents.Inspect(ctx, ih, trackers)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	type fileLink struct {
		streaming.FileInfo
		URL          string `json:"url,omitempty"`
		TranscodeURL string `json:"transcodeUrl,omitempty"`
	}
	files := make([]fileLink, 0, len(st.Files))
	for _, f := range st.Files {
		fl := fileLink{FileInfo: f}
		if streaming.IsVideo(f.Path) {
			q := url.Values{}
			for _, t := range trackers {
				q.Add("tr", t)
			}
			fl.URL = s.Signer.Sign("/api/stream/torrent/"+ih+"/"+strconv.Itoa(f.Index), q)
			if s.Transcoder != nil {
				fl.TranscodeURL = s.Signer.Sign("/api/stream/transcode", url.Values{"src": {fl.URL}})
			}
		}
		files = append(files, fl)
	}
	st.Files = nil
	writeJSON(w, http.StatusOK, map[string]any{"torrent": st, "files": files})
}

func (s *Server) handleRemoveTorrent(w http.ResponseWriter, r *http.Request) {
	if !s.torrentsEnabled(w, r) {
		return
	}
	ih, ok := infoHashParam(w, r)
	if !ok {
		return
	}
	if !s.Torrents.Remove(ih) {
		writeError(w, r, http.StatusNotFound, "not_found", "torrent is not active")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// handleOpenSubHash computes the OpenSubtitles hash of a torrent file, used to
// ask subtitle add-ons for perfectly synced subtitles (videoHash extra).
func (s *Server) handleOpenSubHash(w http.ResponseWriter, r *http.Request) {
	if !s.torrentsEnabled(w, r) {
		return
	}
	ih, ok := infoHashParam(w, r)
	if !ok {
		return
	}
	idx, season, episode, trackers, err := torrentQuery(r)
	if err != nil {
		badRequest(w, r, "fileIdx must be an integer (-1 to guess)")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Minute)
	defer cancel()
	hash, size, name, err := s.Torrents.OpenSubtitlesHash(ctx, ih, idx, season, episode, trackers)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"videoHash": hash, "videoSize": size, "filename": name})
}

// prewarm starts fetching the recommended torrent as soon as its title's
// streams are listed: the page of the title asks for them as it opens, so
// the metadata and the first megabytes are on the server before the viewer
// presses play (Stremio's server does the same when a title is opened). Of a
// copy in the Telegram archive, the index of the video.
func (s *Server) prewarm(it StreamItem, videoID string) {
	if id, audio, ok := streaming.ParseTelegramURL(it.Stream.URL); ok && s.Telegram != nil {
		s.Telegram.Prewarm(id, audio)
		return
	}
	pb := it.Playback
	if s.Torrents == nil || pb.Kind != streaming.KindTorrent || pb.InfoHash == "" || pb.URL == "" {
		return
	}
	idx := -1
	if pb.FileIdx != nil && *pb.FileIdx >= 0 {
		idx = *pb.FileIdx
	}
	season, episode := 0, 0
	if idx < 0 {
		season, episode = streaming.SeriesInfo(videoID)
	}
	s.Torrents.Prewarm(pb.InfoHash, idx, season, episode, pb.Trackers)
}
