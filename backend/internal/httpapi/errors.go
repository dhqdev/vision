package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/auth"
	"github.com/dhqdev/vision/backend/internal/library"
	"github.com/dhqdev/vision/backend/internal/netguard"
	"github.com/dhqdev/vision/backend/internal/store"
	"github.com/dhqdev/vision/backend/internal/streaming"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

// fail maps service errors to HTTP responses.
func (s *Server) fail(w http.ResponseWriter, r *http.Request, err error) {
	var addonErr *stremio.AddonError
	switch {
	case errors.Is(err, store.ErrNotFound), errors.Is(err, addons.ErrNotFound):
		writeError(w, r, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, store.ErrConflict):
		writeError(w, r, http.StatusConflict, "conflict", err.Error())
	case errors.Is(err, auth.ErrInvalidCredentials), errors.Is(err, auth.ErrInvalidToken):
		writeError(w, r, http.StatusUnauthorized, "unauthorized", err.Error())
	case errors.Is(err, auth.ErrAccountDisabled):
		writeError(w, r, http.StatusForbidden, "account_disabled", err.Error())
	case errors.Is(err, auth.ErrWeakPassword), errors.Is(err, library.ErrInvalid), errors.Is(err, library.ErrBadProgress):
		writeError(w, r, http.StatusBadRequest, "invalid_request", err.Error())
	case errors.Is(err, addons.ErrProtected):
		writeError(w, r, http.StatusConflict, "protected_addon", err.Error())
	case errors.Is(err, addons.ErrUnknownRegistry):
		writeError(w, r, http.StatusNotFound, "unknown_registry_addon", err.Error())
	case errors.Is(err, addons.ErrNoPublicInstance):
		writeError(w, r, http.StatusUnprocessableEntity, "self_hosted_addon", err.Error())
	case errors.Is(err, addons.ErrManifestUnavailable):
		writeError(w, r, http.StatusUnprocessableEntity, "manifest_unavailable", err.Error())
	case errors.Is(err, stremio.ErrInvalidTransportURL):
		writeError(w, r, http.StatusBadRequest, "invalid_addon_url", err.Error())
	case errors.Is(err, stremio.ErrInvalidManifest):
		writeError(w, r, http.StatusUnprocessableEntity, "invalid_manifest", err.Error())
	case errors.Is(err, netguard.ErrBlocked):
		writeError(w, r, http.StatusBadRequest, "blocked_address", err.Error())
	case errors.Is(err, aggregator.ErrNoAddon):
		writeError(w, r, http.StatusNotFound, "no_addon", err.Error())
	case errors.Is(err, aggregator.ErrUnsupported):
		writeError(w, r, http.StatusBadRequest, "unsupported", err.Error())
	case errors.Is(err, stremio.ErrNotFound):
		writeError(w, r, http.StatusBadGateway, "addon_not_found", "the add-on answered 404 (resource not found)")
	case errors.As(err, &addonErr):
		writeError(w, r, http.StatusBadGateway, "addon_error", err.Error())
	case errors.Is(err, streaming.ErrInvalidInfoHash), errors.Is(err, streaming.ErrFileNotFound):
		writeError(w, r, http.StatusBadRequest, "invalid_torrent", err.Error())
	case errors.Is(err, streaming.ErrMetaTimeout), errors.Is(err, context.DeadlineExceeded):
		writeError(w, r, http.StatusGatewayTimeout, "timeout", err.Error())
	case errors.Is(err, context.Canceled):
		// client went away; nothing useful to send
		writeError(w, r, 499, "canceled", "request canceled")
	default:
		s.Log.Error("request failed", "path", r.URL.Path, "err", err, "requestId", reqID(r))
		s.recordServerError(r, err)
		writeError(w, r, http.StatusInternalServerError, "internal", "internal server error")
	}
}

func badRequest(w http.ResponseWriter, r *http.Request, msg string) {
	writeError(w, r, http.StatusBadRequest, "invalid_request", msg)
}
