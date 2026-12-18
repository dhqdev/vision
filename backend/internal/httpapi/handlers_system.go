package httpapi

import (
	"bytes"
	"context"
	_ "embed"
	"net/http"
	"time"

	"github.com/dhqdev/vision/backend/internal/version"
)

//go:embed openapi.yaml
var openAPISpec []byte

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleReady(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if err := s.Store.Ping(ctx); err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "unavailable", "database": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ready", "database": "ok"})
}

func (s *Server) handleVersion(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, version.Get())
}

func (s *Server) handleInfo(w http.ResponseWriter, r *http.Request) {
	users, err := s.Store.CountUsers(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	ffmpeg := ""
	if s.Transcoder != nil {
		ffmpeg = s.Transcoder.Version()
	}
	torrentPort := 0
	if s.Torrents != nil {
		torrentPort = s.Torrents.ListenPort()
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"name":              "Vision",
		"version":           version.Get(),
		"registrationOpen":  s.Config.AllowRegistration || users == 0,
		"setupRequired":     users == 0,
		"defaultAddons":     s.Config.DefaultAddons,
		"streamLinkTtlSecs": int(s.Config.StreamTokenTTL.Seconds()),
		"features": map[string]any{
			"torrent":        s.Torrents != nil,
			"torrentPort":    torrentPort,
			"transcode":      s.Transcoder != nil,
			"transcodeVideo": s.Transcoder != nil && s.Config.TranscodeVideo,
			"ffmpeg":         ffmpeg,
			"proxy":          true,
			"subtitles":      true,
		},
		"uptimeSeconds": int(time.Since(s.StartedAt).Seconds()),
	})
}

func (s *Server) handleOpenAPI(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/yaml; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	_, _ = w.Write(bytes.Replace(openAPISpec, []byte(`version: "0.1.0"`), []byte(`version: "`+version.Get().Version+`"`), 1))
}

const docsHTML = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Vision API — documentação</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css">
<style>body{margin:0;background:#fafafa}</style>
</head>
<body>
<div id="swagger"></div>
<script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js" crossorigin></script>
<script>
window.ui = SwaggerUIBundle({
  url: "openapi.yaml",
  dom_id: "#swagger",
  deepLinking: true,
  persistAuthorization: true,
  tryItOutEnabled: true
});
</script>
</body>
</html>`

func (s *Server) handleDocs(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = w.Write([]byte(docsHTML))
}
