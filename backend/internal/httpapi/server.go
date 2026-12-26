// Package httpapi exposes the REST API.
package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"runtime/debug"
	"strings"
	"time"

	"golang.org/x/sync/singleflight"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/auth"
	"github.com/dhqdev/vision/backend/internal/cache"
	"github.com/dhqdev/vision/backend/internal/config"
	"github.com/dhqdev/vision/backend/internal/epg"
	"github.com/dhqdev/vision/backend/internal/library"
	"github.com/dhqdev/vision/backend/internal/push"
	"github.com/dhqdev/vision/backend/internal/routing"
	"github.com/dhqdev/vision/backend/internal/store"
	"github.com/dhqdev/vision/backend/internal/streaming"
	"github.com/dhqdev/vision/backend/internal/stremio"
	"github.com/dhqdev/vision/backend/internal/telegram"
	"github.com/dhqdev/vision/backend/internal/tmdb"
	"github.com/dhqdev/vision/backend/internal/trailers"
	"github.com/dhqdev/vision/backend/internal/updater"
	"github.com/dhqdev/vision/backend/internal/worldtv"
)

// Deps are the services used by the handlers.
type Deps struct {
	Config     *config.Config
	Store      *store.Store
	Auth       *auth.Service
	Addons     *addons.Service
	Agg        *aggregator.Aggregator
	Router     *routing.Tracker // automatic ranking of the system add-ons (may be nil)
	Library    *library.Service
	Client     *stremio.Client
	Signer     *streaming.Signer
	Torrents   *streaming.TorrentEngine // nil when disabled
	Proxy      *streaming.Proxy
	Subtitles  *streaming.SubtitleConverter
	Transcoder *streaming.Transcoder // nil when ffmpeg is unavailable
	TMDB       *tmdb.Client          // posters, pt-BR synopsis, cast (nil or no key: disabled)
	Trailers   *trailers.Finder      // trailers that play inside the pages (nil: off)
	Telegram   *telegram.Service     // archive in a Telegram channel (nil: not configured)
	Updater    *updater.Updater      // new versions from GitHub Packages (nil: off)
	Guide      *epg.Guide            // TV program guide (nil: off)
	World      *worldtv.List         // live channels by country (nil: off)
	Push       *push.Service         // notifications on the phone (nil: off)
	Log        *slog.Logger
	StartedAt  time.Time
	// Stopping closes when the server is going away; nil means never.
	Stopping <-chan struct{}
}

// Server holds the router.
type Server struct {
	Deps
	mux       *http.ServeMux
	authLimit *rateLimiter
	apiLimit  *rateLimiter
	pairLimit *rateLimiter
	pairs     *pairBook
	chat      *chatHub
	remote    *remoteHub                   // the TVs with Vision open, for the phones
	names     *titleNames                  // the Portuguese names, for the catalogs in English
	charts    *cache.Cache[map[string]any] // charts of the panel, per period
	chartsRun singleflight.Group
}

// New builds the HTTP handler with every route and middleware.
func New(d Deps) http.Handler {
	s := &Server{
		Deps:      d,
		mux:       http.NewServeMux(),
		authLimit: newRateLimiter(d.Config.AuthRatePerMinute),
		apiLimit:  newRateLimiter(d.Config.APIRatePerMinute),
		pairLimit: newRateLimiter(d.Config.AuthRatePerMinute * 6), // a TV asks every 3 s
		pairs:     newPairBook(),
		chat:      newChatHub(),
		remote:    newRemoteHub(d.Stopping),
		names:     newTitleNames(d),
		charts:    cache.New[map[string]any](8),
	}
	go s.names.ready() // the names of earlier runs, before the first page asks
	s.routes()
	var h http.Handler = s.mux
	h = compressJSON(h)
	h = s.limitBody(h)
	h = s.cors(h)
	h = securityHeaders(h)
	h = s.logRequests(h)
	h = s.recoverer(h)
	h = requestID(h)
	return h
}

func (s *Server) routes() {
	m := s.mux
	// System
	m.HandleFunc("GET /healthz", s.handleHealth)
	m.HandleFunc("GET /readyz", s.handleReady)
	m.HandleFunc("GET /api/version", s.handleVersion)
	m.HandleFunc("GET /api/info", s.handleInfo)
	m.HandleFunc("GET /api/docs", s.handleDocs)
	m.HandleFunc("GET /api/openapi.yaml", s.handleOpenAPI)

	// Auth & account
	m.Handle("POST /api/auth/register", s.limited(s.authLimit, http.HandlerFunc(s.handleRegister)))
	m.Handle("POST /api/auth/login", s.limited(s.authLimit, http.HandlerFunc(s.handleLogin)))
	m.Handle("POST /api/auth/refresh", s.limited(s.authLimit, http.HandlerFunc(s.handleRefresh)))
	m.HandleFunc("POST /api/auth/logout", s.handleLogout)
	m.Handle("POST /api/auth/tv", s.limited(s.authLimit, http.HandlerFunc(s.handlePairStart)))
	m.Handle("POST /api/auth/tv/token", s.limited(s.pairLimit, http.HandlerFunc(s.handlePairToken)))
	m.Handle("GET /api/auth/tv/{code}", s.limited(s.authLimit, s.authed(s.handlePairInfo)))
	m.Handle("POST /api/auth/tv/{code}", s.limited(s.authLimit, s.authed(s.handlePairAnswer)))
	m.Handle("GET /api/me", s.authed(s.handleMe))
	m.Handle("PATCH /api/me", s.authed(s.handleUpdateMe))
	m.Handle("PUT /api/me/password", s.authed(s.handleChangePassword))
	m.Handle("DELETE /api/me", s.authed(s.handleDeleteMe))

	// Profiles of the account (each with its own library, progress and settings)
	m.Handle("GET /api/profiles", s.authed(s.handleListProfiles))
	m.Handle("POST /api/profiles", s.authed(s.handleCreateProfile))
	m.Handle("PATCH /api/profiles/{id}", s.authed(s.handlePatchProfile))
	m.Handle("DELETE /api/profiles/{id}", s.authed(s.handleDeleteProfile))
	m.Handle("POST /api/profiles/{id}/unlock", s.limited(s.authLimit, s.authed(s.handleUnlockProfile)))

	// Watch on the TV: the phone sends what it plays and becomes the remote control
	m.Handle("POST /api/remote/tv", s.authed(s.handleRemoteTVPoll))
	m.Handle("POST /api/remote/tv/state", s.authed(s.handleRemoteTVState))
	m.Handle("GET /api/remote/tvs", s.authed(s.handleRemoteTVs))
	m.Handle("GET /api/remote/tvs/{id}", s.authed(s.handleRemoteTV))
	m.Handle("POST /api/remote/tvs/{id}", s.authed(s.handleRemoteCommand))

	// Subscription and payment by Pix (Mercado Pago)
	m.Handle("GET /api/billing", s.authed(s.handleBilling))
	m.Handle("GET /api/billing/plans", s.authed(s.handleBillingPlans))
	m.Handle("POST /api/billing/pix", s.limited(s.authLimit, s.authed(s.handleBillingPix)))
	m.Handle("GET /api/billing/pix/{id}", s.authed(s.handleBillingPixStatus))
	m.Handle("GET /api/billing/payments", s.authed(s.handleBillingPayments))
	m.HandleFunc("POST /api/pagamentos/mercadopago", s.handleMercadoPagoNotice)

	// Add-ons
	m.Handle("GET /api/addons", s.authed(s.handleListAddons))
	m.Handle("POST /api/addons", s.authed(s.handleInstallAddon))
	m.Handle("POST /api/addons/inspect", s.authed(s.handleInspectAddon))
	m.Handle("PUT /api/addons/order", s.authed(s.handleReorderAddons))
	m.Handle("POST /api/addons/refresh", s.authed(s.handleRefreshAllAddons))
	m.Handle("POST /api/addons/reset", s.authed(s.handleResetAddons))
	m.Handle("GET /api/addons/system", s.authed(s.handlePublicSystemAddons))
	m.Handle("GET /api/addons/{key}", s.authed(s.handleGetAddon))
	m.Handle("PATCH /api/addons/{key}", s.authed(s.handlePatchAddon))
	m.Handle("DELETE /api/addons/{key}", s.authed(s.handleDeleteAddon))
	m.Handle("POST /api/addons/{key}/refresh", s.authed(s.handleRefreshAddon))

	// Super admin: system add-ons and their health
	m.Handle("GET /api/superadmin/addons", s.panel(s.handleSystemAddons))
	m.Handle("POST /api/superadmin/addons", s.panel(s.handleAddSystemAddon))
	m.Handle("PUT /api/superadmin/addons/order", s.panel(s.handleReorderSystemAddons))
	m.Handle("POST /api/superadmin/addons/check", s.panel(s.handleCheckAllSystemAddons))
	m.Handle("GET /api/superadmin/addons/{key}", s.panel(s.handleGetSystemAddon))
	m.Handle("PATCH /api/superadmin/addons/{key}", s.panel(s.handlePatchSystemAddon))
	m.Handle("DELETE /api/superadmin/addons/{key}", s.panel(s.handleDeleteSystemAddon))
	m.Handle("POST /api/superadmin/addons/{key}/check", s.panel(s.handleCheckSystemAddon))
	m.Handle("GET /api/superadmin/routing", s.panel(s.handleRouting))
	m.Handle("POST /api/superadmin/routing/reset", s.panel(s.handleRoutingReset))
	m.Handle("GET /api/superadmin/catalog/check", s.panel(s.handleCatalogStatus))
	m.Handle("POST /api/superadmin/catalog/check", s.panel(s.handleCatalogCheck))

	// Super admin panel (/admin): two-step verification
	m.Handle("GET /api/superadmin/2fa", s.superadmin(s.handle2FAState))
	m.Handle("POST /api/superadmin/2fa/setup", s.superadmin(s.handle2FASetup))
	m.Handle("POST /api/superadmin/2fa/enable", s.limited(s.authLimit, s.superadmin(s.handle2FAEnable)))
	m.Handle("POST /api/superadmin/2fa/verify", s.limited(s.authLimit, s.superadmin(s.handle2FAVerify)))
	m.Handle("POST /api/superadmin/2fa/recovery-codes", s.panel(s.handle2FARecovery))
	m.Handle("POST /api/superadmin/2fa/disable", s.limited(s.authLimit, s.panel(s.handle2FADisable)))
	m.Handle("DELETE /api/superadmin/2fa/devices", s.panel(s.handle2FAForgetDevices))
	m.Handle("DELETE /api/superadmin/2fa/devices/{id}", s.panel(s.handle2FAForgetDevices))

	// Super admin panel: numbers, server health, accounts, access, errors, update
	m.Handle("GET /api/superadmin/overview", s.panel(s.handlePanelOverview))
	m.Handle("GET /api/superadmin/charts", s.panel(s.handlePanelCharts))
	m.Handle("GET /api/superadmin/monitor", s.panel(s.handlePanelMonitor))
	m.Handle("GET /api/superadmin/users", s.panel(s.handlePanelUsers))
	m.Handle("POST /api/superadmin/users", s.panel(s.handlePanelCreateUser))
	m.Handle("GET /api/superadmin/users/{id}", s.panel(s.handlePanelUser))
	m.Handle("PATCH /api/superadmin/users/{id}", s.panel(s.handlePanelPatchUser))
	m.Handle("DELETE /api/superadmin/users/{id}", s.panel(s.handleAdminDeleteUser))
	m.Handle("POST /api/superadmin/users/{id}/impersonate", s.panel(s.handlePanelImpersonate))
	m.Handle("POST /api/superadmin/users/{id}/sessions/revoke", s.panel(s.handlePanelRevokeUserSessions))
	m.Handle("GET /api/superadmin/sessions", s.panel(s.handlePanelSessions))
	m.Handle("DELETE /api/superadmin/sessions/{id}", s.panel(s.handlePanelRevokeSession))
	m.Handle("GET /api/superadmin/logins", s.panel(s.handlePanelLogins))
	m.Handle("GET /api/superadmin/playback", s.panel(s.handlePanelPlayback))
	m.Handle("GET /api/superadmin/errors", s.panel(s.handlePanelErrors))
	m.Handle("DELETE /api/superadmin/errors", s.panel(s.handlePanelClearErrors))
	m.Handle("DELETE /api/superadmin/errors/{id}", s.panel(s.handlePanelClearErrors))
	m.Handle("GET /api/superadmin/update", s.panel(s.handlePanelUpdate))
	m.Handle("POST /api/superadmin/update", s.panel(s.handlePanelRunUpdate))
	m.Handle("PATCH /api/superadmin/update", s.panel(s.handlePanelUpdateSettings))

	// Super admin panel: plans, subscriptions, payments and Mercado Pago
	m.Handle("GET /api/superadmin/plans", s.panel(s.handlePanelPlans))
	m.Handle("POST /api/superadmin/plans", s.panel(s.handlePanelSavePlan))
	m.Handle("PATCH /api/superadmin/plans/{id}", s.panel(s.handlePanelSavePlan))
	m.Handle("DELETE /api/superadmin/plans/{id}", s.panel(s.handlePanelDeletePlan))
	m.Handle("GET /api/superadmin/subscriptions", s.panel(s.handlePanelSubscriptions))
	m.Handle("POST /api/superadmin/subscriptions", s.panel(s.handlePanelCreateSubscription))
	m.Handle("PATCH /api/superadmin/subscriptions/{id}", s.panel(s.handlePanelPatchSubscription))
	m.Handle("POST /api/superadmin/subscriptions/{id}/renew", s.panel(s.handlePanelRenewSubscription))
	m.Handle("DELETE /api/superadmin/subscriptions/{id}", s.panel(s.handlePanelDeleteSubscription))
	m.Handle("GET /api/superadmin/payments", s.panel(s.handlePanelPayments))
	m.Handle("GET /api/superadmin/billing", s.panel(s.handlePanelBilling))
	m.Handle("PATCH /api/superadmin/billing", s.panel(s.handlePanelSaveBilling))
	m.Handle("POST /api/superadmin/billing/check", s.panel(s.handlePanelCheckBilling))
	m.Handle("POST /api/superadmin/billing/test-pix", s.panel(s.handlePanelTestPix))
	m.Handle("GET /api/superadmin/billing/test-pix/{id}", s.panel(s.handlePanelTestPixStatus))

	// Super admin panel: Telegram archive
	m.Handle("GET /api/superadmin/telegram", s.panel(s.handleTelegramSummary))
	m.Handle("PATCH /api/superadmin/telegram", s.panel(s.handleTelegramSettings))
	m.Handle("PUT /api/superadmin/telegram/credentials", s.panel(s.handleTelegramCredentials))
	m.Handle("POST /api/superadmin/telegram/check", s.panel(s.handleTelegramCheck))
	m.Handle("POST /api/superadmin/telegram/files", s.panel(s.handleTelegramArchive))
	m.Handle("POST /api/superadmin/telegram/files/{id}/retry", s.panel(s.handleTelegramRetry))
	m.Handle("DELETE /api/superadmin/telegram/files/{id}", s.panel(s.handleTelegramDelete))

	// Registry
	m.Handle("GET /api/registry", s.authed(s.handleRegistry))
	m.Handle("GET /api/registry/categories", s.authed(s.handleRegistryCategories))
	m.Handle("GET /api/registry/sync", s.admin(s.handleRegistrySyncStatus))
	m.Handle("POST /api/registry/sync", s.admin(s.handleRegistrySync))

	// Discovery (aggregated over the user's add-ons)
	m.Handle("GET /api/sections", s.authed(s.handleSections))
	m.Handle("GET /api/types", s.authed(s.handleTypes))
	m.Handle("GET /api/catalogs", s.authed(s.handleCatalogs))
	m.Handle("GET /api/tv/channels", s.authed(s.handleTVChannels))
	m.Handle("GET /api/tv/guide", s.authed(s.handleTVGuide))
	m.Handle("GET /api/tv/games", s.authed(s.handleTVGames))
	m.Handle("GET /api/tv/reminders", s.authed(s.handleReminders))
	m.Handle("POST /api/tv/reminders", s.authed(s.handleAddReminder))
	m.Handle("DELETE /api/tv/reminders/{id}", s.authed(s.handleDeleteReminder))
	// Notifications on the phone (Web Push)
	m.Handle("GET /api/push", s.authed(s.handlePushInfo))
	m.Handle("POST /api/push/subscribe", s.authed(s.handlePushSubscribe))
	m.Handle("POST /api/push/unsubscribe", s.authed(s.handlePushUnsubscribe))
	m.Handle("POST /api/push/test", s.limited(s.authLimit, s.authed(s.handlePushTest)))
	m.Handle("GET /api/board", s.authed(s.handleBoard))
	m.Handle("GET /api/catalog/{addon}/{type}/{id}", s.authed(s.handleCatalog))
	m.Handle("GET /api/search", s.authed(s.handleSearch))
	m.Handle("GET /api/search/suggest", s.authed(s.handleSearchSuggest))
	m.Handle("GET /api/search/ideas", s.authed(s.handleSearchIdeas))
	m.Handle("GET /api/search/history", s.authed(s.handleSearchHistory))
	m.Handle("POST /api/search/history", s.authed(s.handleAddSearchHistory))
	m.Handle("DELETE /api/search/history", s.authed(s.handleClearSearchHistory))
	m.Handle("GET /api/meta/{type}/{id}", s.authed(s.handleMeta))
	m.Handle("GET /api/trending", s.authed(s.handleTrending))
	m.Handle("GET /api/providers", s.authed(s.handleProviders))
	m.Handle("GET /api/providers/{id}/titles", s.authed(s.handleProviderTitles))
	m.Handle("GET /api/details/{type}/{id}", s.authed(s.handleDetails))
	m.Handle("GET /api/details/{type}/{id}/season/{season}", s.authed(s.handleSeasonDetails))
	m.Handle("GET /api/trailers/{type}/{id}", s.authed(s.handleTrailers))
	m.Handle("GET /api/streams/{type}/{id}", s.paid(s.handleStreams))
	m.Handle("POST /api/streams/report", s.authed(s.handleStreamReport))
	m.Handle("GET /api/subtitles/{type}/{id}", s.authed(s.handleSubtitles))
	m.Handle("GET /api/comments/{type}/{id}", s.authed(s.handleComments))
	m.Handle("POST /api/comments/{type}/{id}", s.authed(s.handleAddComment))
	m.Handle("DELETE /api/comments/{id}", s.authed(s.handleDeleteComment))

	// Library & progress
	m.Handle("GET /api/library", s.authed(s.handleLibrary))
	m.Handle("GET /api/library/continue-watching", s.authed(s.handleContinueWatching))
	m.Handle("GET /api/library/{type}/{id}", s.authed(s.handleGetLibraryItem))
	m.Handle("PUT /api/library/{type}/{id}", s.authed(s.handleAddLibraryItem))
	m.Handle("DELETE /api/library/{type}/{id}", s.authed(s.handleRemoveLibraryItem))
	m.Handle("POST /api/library/{type}/{id}/progress", s.authed(s.handleProgress))
	m.Handle("POST /api/library/{type}/{id}/watched", s.authed(s.handleWatched))
	m.Handle("POST /api/library/{type}/{id}/dismiss", s.authed(s.handleDismiss))

	// Playback and app reports (the panel's numbers)
	m.Handle("POST /api/playback/heartbeat", s.authed(s.handleHeartbeat))
	m.Handle("POST /api/errors", s.limited(s.authLimit, http.HandlerFunc(s.handleErrorReport)))

	// Settings
	m.Handle("GET /api/settings", s.authed(s.handleGetSettings))
	m.Handle("PATCH /api/settings", s.authed(s.handlePatchSettings))
	m.Handle("DELETE /api/settings", s.authed(s.handleResetSettings))

	// Streaming server: JSON endpoints (Bearer token)
	m.Handle("POST /api/stream/resolve", s.paid(s.handleResolveStream))
	m.Handle("GET /api/stream/torrents", s.authed(s.handleListTorrents))
	m.Handle("POST /api/stream/torrents/{infoHash}/inspect", s.paid(s.handleInspectTorrent))
	m.Handle("GET /api/stream/torrents/{infoHash}", s.authed(s.handleTorrentStats))
	m.Handle("DELETE /api/stream/torrents/{infoHash}", s.admin(s.handleRemoveTorrent))
	m.Handle("GET /api/stream/torrents/{infoHash}/{fileIdx}/opensubhash", s.authed(s.handleOpenSubHash))

	// Streaming server: media endpoints (signed URLs, usable by <video>/VLC/ffmpeg)
	m.Handle("GET /api/stream/torrent/{infoHash}/{fileIdx}", s.signed(s.handleTorrentStream))
	m.Handle("HEAD /api/stream/torrent/{infoHash}/{fileIdx}", s.signed(s.handleTorrentStream))
	m.Handle("GET /api/stream/proxy", s.signed(s.Proxy.ServeHTTP))
	m.Handle("HEAD /api/stream/proxy", s.signed(s.Proxy.ServeHTTP))
	m.Handle("GET /api/stream/subtitles.vtt", s.signed(s.Subtitles.ServeHTTP))
	m.Handle("GET /api/stream/transcode", s.signed(s.handleTranscode))
	m.Handle("GET /api/stream/probe", s.signed(s.handleProbe))
	m.Handle("GET /api/stream/telegram/{id}", s.signed(s.handleTelegramStream))
	m.Handle("HEAD /api/stream/telegram/{id}", s.signed(s.handleTelegramStream))
	m.Handle("GET /api/stream/hls", s.signed(s.handleHLSStart))
	m.HandleFunc("GET /api/stream/hls/{id}/{file}", s.handleHLSFile)
	m.HandleFunc("DELETE /api/stream/hls/{id}", s.handleHLSStop)

	// Admin
	m.Handle("GET /api/admin/stats", s.admin(s.handleAdminStats))
	m.Handle("GET /api/admin/users", s.admin(s.handleAdminUsers))
	m.Handle("PATCH /api/admin/users/{id}", s.admin(s.handleAdminPatchUser))
	m.Handle("DELETE /api/admin/users/{id}", s.admin(s.handleAdminDeleteUser))
	m.Handle("POST /api/admin/cache/purge", s.admin(s.handleAdminPurgeCache))

	// Chat with the support team (messages)
	m.Handle("GET /api/chat", s.authed(s.handleChatGet))
	m.Handle("GET /api/chat/summary", s.authed(s.handleChatSummary))
	m.Handle("GET /api/chat/events", s.authed(s.handleChatEvents))
	m.Handle("POST /api/chat/messages", s.authed(s.handleChatSend))
	m.Handle("DELETE /api/chat/messages/{id}", s.authed(s.handleChatDelete))
	m.Handle("POST /api/chat/attachments", s.authed(s.handleChatUpload))
	m.Handle("GET /api/chat/attachments/{id}", s.authed(s.handleChatAttachment))
	m.Handle("POST /api/chat/read", s.authed(s.handleChatRead))
	m.Handle("POST /api/chat/typing", s.authed(s.handleChatTyping))
	m.Handle("GET /api/admin/chat/conversations", s.admin(s.handleAdminChatInbox))
	m.Handle("GET /api/admin/chat/summary", s.admin(s.handleAdminChatSummary))
	m.Handle("GET /api/admin/chat/attachments/{id}", s.admin(s.handleAdminChatAttachment))
	m.Handle("DELETE /api/admin/chat/messages/{id}", s.admin(s.handleAdminChatDelete))
	m.Handle("GET /api/admin/chat/{userId}", s.admin(s.handleAdminChatGet))
	m.Handle("POST /api/admin/chat/{userId}/messages", s.admin(s.handleAdminChatSend))
	m.Handle("POST /api/admin/chat/{userId}/attachments", s.admin(s.handleAdminChatUpload))
	m.Handle("POST /api/admin/chat/{userId}/read", s.admin(s.handleAdminChatRead))
	m.Handle("POST /api/admin/chat/{userId}/typing", s.admin(s.handleAdminChatTyping))

	m.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, r, http.StatusNotFound, "not_found", "route not found")
	})
	if s.Config.WebDir != "" {
		// "/" (any method) and not "GET /": the latter conflicts with the
		// "/api/" catch-all above in Go's ServeMux.
		spa := spaHandler(s.Config.WebDir)
		m.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodGet && r.Method != http.MethodHead {
				w.Header().Set("Allow", "GET, HEAD")
				writeError(w, r, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
				return
			}
			spa.ServeHTTP(w, r)
		})
		return
	}
	m.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/" {
			writeJSON(w, http.StatusOK, map[string]any{"name": "Vision API", "docs": "/api/docs", "openapi": "/api/openapi.yaml"})
			return
		}
		writeError(w, r, http.StatusNotFound, "not_found", "route not found")
	})
}

// Middleware -----------------------------------------------------------------

type ctxKeyRequestID struct{}

func requestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get("X-Request-Id")
		if id == "" || len(id) > 64 {
			b := make([]byte, 8)
			_, _ = rand.Read(b)
			id = hex.EncodeToString(b)
		}
		w.Header().Set("X-Request-Id", id)
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxKeyRequestID{}, id)))
	})
}

func reqID(r *http.Request) string {
	id, _ := r.Context().Value(ctxKeyRequestID{}).(string)
	return id
}

type statusRecorder struct {
	http.ResponseWriter
	status int
	bytes  int64
}

func (s *statusRecorder) WriteHeader(code int) {
	if s.status == 0 {
		s.status = code
	}
	s.ResponseWriter.WriteHeader(code)
}

func (s *statusRecorder) Write(b []byte) (int, error) {
	if s.status == 0 {
		s.status = http.StatusOK
	}
	n, err := s.ResponseWriter.Write(b)
	s.bytes += int64(n)
	return n, err
}

// Flush keeps streaming responses working through the recorder.
func (s *statusRecorder) Flush() {
	if f, ok := s.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

// Unwrap lets http.ResponseController reach the real writer.
func (s *statusRecorder) Unwrap() http.ResponseWriter { return s.ResponseWriter }

func (s *Server) logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w}
		next.ServeHTTP(rec, r)
		if r.URL.Path == "/healthz" {
			return
		}
		level := slog.LevelInfo
		if rec.status >= 500 {
			level = slog.LevelError
		} else if strings.HasPrefix(r.URL.Path, "/api/stream/") || strings.HasPrefix(r.URL.Path, "/api/remote/") {
			level = slog.LevelDebug // media requests are very chatty (range requests)
		}
		s.Log.Log(r.Context(), level, "http",
			"method", r.Method, "path", r.URL.Path, "status", rec.status, "bytes", rec.bytes,
			"duration", time.Since(start).Round(time.Millisecond).String(), "ip", s.clientIP(r), "requestId", reqID(r))
	})
}

func (s *Server) recoverer(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if v := recover(); v != nil {
				if v == http.ErrAbortHandler {
					panic(v)
				}
				s.Log.Error("panic", "err", v, "stack", string(debug.Stack()), "requestId", reqID(r))
				s.recordServerError(r, fmt.Errorf("panic: %v", v))
				writeError(w, r, http.StatusInternalServerError, "internal", "internal server error")
			}
		}()
		next.ServeHTTP(w, r)
	})
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		if !strings.HasPrefix(r.URL.Path, "/api/stream/") && r.URL.Path != "/api/docs" {
			h.Set("X-Frame-Options", "DENY")
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) cors(next http.Handler) http.Handler {
	allowAll := len(s.Config.CORSOrigins) == 0 || (len(s.Config.CORSOrigins) == 1 && s.Config.CORSOrigins[0] == "*")
	allowed := map[string]bool{}
	for _, o := range s.Config.CORSOrigins {
		allowed[strings.TrimRight(o, "/")] = true
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" && (allowAll || allowed[origin]) {
			if allowAll {
				w.Header().Set("Access-Control-Allow-Origin", "*")
			} else {
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Add("Vary", "Origin")
			}
			w.Header().Set("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges, X-Request-Id, X-Vision-Duration, X-Vision-File-Name, X-Vision-File-Index")
		}
		if r.Method == http.MethodOptions && r.Header.Get("Access-Control-Request-Method") != "" {
			w.Header().Set("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, Range, X-Request-Id, X-Vision-Profile, X-Vision-2FA, X-File-Name, X-Duration-Ms, X-Width, X-Height")
			w.Header().Set("Access-Control-Max-Age", "600")
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) limitBody(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Body != nil {
			limit := s.Config.MaxRequestBodySize
			if isChatUpload(r) && limit < chatMaxAttachment+64<<10 {
				limit = chatMaxAttachment + 64<<10
			}
			r.Body = http.MaxBytesReader(w, r.Body, limit)
		}
		next.ServeHTTP(w, r)
	})
}

// clientIP returns the address used for rate limiting and logs. Behind a
// trusted reverse proxy, X-Real-IP (set by the proxy) wins; otherwise the
// last X-Forwarded-For hop is used, since earlier entries are client supplied.
func (s *Server) clientIP(r *http.Request) string {
	if s.Config.TrustProxy {
		if xr := strings.TrimSpace(r.Header.Get("X-Real-Ip")); net.ParseIP(xr) != nil {
			return xr
		}
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			parts := strings.Split(xff, ",")
			if ip := strings.TrimSpace(parts[len(parts)-1]); net.ParseIP(ip) != nil {
				return ip
			}
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// authed requires a valid Bearer access token.
func (s *Server) authed(h http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		tok, ok := bearer(r)
		if !ok {
			writeError(w, r, http.StatusUnauthorized, "unauthorized", "missing bearer token")
			return
		}
		claims, err := s.Auth.ParseAccess(tok)
		if err != nil {
			writeError(w, r, http.StatusUnauthorized, "unauthorized", "invalid or expired token")
			return
		}
		p := &auth.Principal{UserID: claims.Subject, Role: claims.Role, Email: claims.Email, SuperAdmin: claims.SuperAdmin}
		if !s.apiLimit.allow(p.UserID) {
			w.Header().Set("Retry-After", "60")
			writeError(w, r, http.StatusTooManyRequests, "rate_limited", "too many requests")
			return
		}
		// The token is good for an hour by itself: suspending or deleting the account, or
		// ending the session, takes effect now. A database hiccup signs nobody out.
		if active, err := s.Store.SessionActive(r.Context(), p.UserID, claims.Session); err == nil && !active {
			writeError(w, r, http.StatusUnauthorized, "unauthorized", "session ended")
			return
		}
		s.withProfile(r, p)
		h(w, r.WithContext(auth.WithPrincipal(r.Context(), p)))
	})
}

// admin requires an administrator.
func (s *Server) admin(h http.HandlerFunc) http.Handler {
	return s.authed(func(w http.ResponseWriter, r *http.Request) {
		if !auth.FromContext(r.Context()).IsAdmin() {
			writeError(w, r, http.StatusForbidden, "forbidden", "administrator role required")
			return
		}
		h(w, r)
	})
}

// superadmin requires the super admin defined in the stack. The flag is
// re-checked in the database so a demoted account loses access at once.
func (s *Server) superadmin(h http.HandlerFunc) http.Handler {
	return s.authed(func(w http.ResponseWriter, r *http.Request) {
		p := auth.FromContext(r.Context())
		if !p.IsSuperAdmin() {
			writeError(w, r, http.StatusForbidden, "forbidden", "super admin required")
			return
		}
		u, err := s.Store.GetUserByID(r.Context(), p.UserID)
		if err != nil || !u.SuperAdmin || u.Disabled {
			writeError(w, r, http.StatusForbidden, "forbidden", "super admin required")
			return
		}
		h(w, r)
	})
}

// signed requires a valid HMAC signature in the query (media endpoints).
func (s *Server) signed(h http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := s.Signer.Verify(r.URL.Path, r.URL.Query()); err != nil {
			writeError(w, r, http.StatusForbidden, "bad_signature", err.Error())
			return
		}
		h(w, r)
	})
}

func (s *Server) limited(l *rateLimiter, h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !l.allow(s.clientIP(r)) {
			w.Header().Set("Retry-After", "60")
			writeError(w, r, http.StatusTooManyRequests, "rate_limited", "too many attempts, try again in a minute")
			return
		}
		h.ServeHTTP(w, r)
	})
}

func bearer(r *http.Request) (string, bool) {
	h := r.Header.Get("Authorization")
	if len(h) > 7 && strings.EqualFold(h[:7], "bearer ") {
		return strings.TrimSpace(h[7:]), true
	}
	return "", false
}

func principal(r *http.Request) *auth.Principal { return auth.FromContext(r.Context()) }
