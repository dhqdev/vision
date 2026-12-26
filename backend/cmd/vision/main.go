// Command vision runs the Vision server: a Stremio-compatible add-on client,
// aggregator and streaming server with a REST API.
package main

import (
	"bufio"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/auth"
	"github.com/dhqdev/vision/backend/internal/cache"
	"github.com/dhqdev/vision/backend/internal/config"
	"github.com/dhqdev/vision/backend/internal/epg"
	"github.com/dhqdev/vision/backend/internal/httpapi"
	"github.com/dhqdev/vision/backend/internal/library"
	"github.com/dhqdev/vision/backend/internal/netguard"
	"github.com/dhqdev/vision/backend/internal/push"
	"github.com/dhqdev/vision/backend/internal/routing"
	"github.com/dhqdev/vision/backend/internal/store"
	"github.com/dhqdev/vision/backend/internal/streaming"
	"github.com/dhqdev/vision/backend/internal/stremio"
	"github.com/dhqdev/vision/backend/internal/telegram"
	"github.com/dhqdev/vision/backend/internal/tmdb"
	"github.com/dhqdev/vision/backend/internal/trailers"
	"github.com/dhqdev/vision/backend/internal/updater"
	"github.com/dhqdev/vision/backend/internal/version"
	"github.com/dhqdev/vision/backend/internal/worldtv"
)

func main() {
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		os.Exit(healthcheck())
	}
	showVersion := flag.Bool("version", false, "print the version and exit")
	flag.Parse()
	if *showVersion {
		v := version.Get()
		fmt.Printf("vision %s (commit %s, built %s, %s %s/%s)\n", v.Version, v.Commit, v.BuildDate, v.GoVersion, v.OS, v.Arch)
		return
	}
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "vision:", err)
		os.Exit(1)
	}
}

// healthcheck is used by the container HEALTHCHECK (no curl/wget needed).
func healthcheck() int {
	addr := os.Getenv("VISION_ADDR")
	port := "8080"
	if _, p, err := net.SplitHostPort(addr); err == nil && p != "" {
		port = p
	}
	client := &http.Client{Timeout: 3 * time.Second}
	resp, err := client.Get("http://127.0.0.1:" + port + "/healthz")
	if err != nil {
		fmt.Fprintln(os.Stderr, "unhealthy:", err)
		return 1
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		fmt.Fprintln(os.Stderr, "unhealthy: status", resp.StatusCode)
		return 1
	}
	return 0
}

func newLogger(level, format string) *slog.Logger {
	var lv slog.Level
	switch level {
	case "debug":
		lv = slog.LevelDebug
	case "warn", "warning":
		lv = slog.LevelWarn
	case "error":
		lv = slog.LevelError
	default:
		lv = slog.LevelInfo
	}
	opts := &slog.HandlerOptions{Level: lv}
	if format == "json" {
		return slog.New(slog.NewJSONHandler(os.Stdout, opts))
	}
	return slog.New(slog.NewTextHandler(os.Stdout, opts))
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	log := newLogger(cfg.LogLevel, cfg.LogFormat)
	slog.SetDefault(log)
	v := version.Get()
	log.Info("starting Vision", "version", v.Version, "commit", v.Commit, "arch", v.Arch, "addr", cfg.Addr, "dataDir", cfg.DataDir)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	// Films only pass through memory. What older versions left on disk goes now
	// and, in case one of them was still running, again every few minutes.
	go streaming.KeepDiskClean(ctx, cfg.DataDir, cfg.TorrentDir, log)

	st, err := store.Open(cfg.DBPath)
	if err != nil {
		return fmt.Errorf("open database: %w", err)
	}
	defer st.Close()

	policy := netguard.Policy{AllowPrivate: cfg.AllowPrivateNetworks, AllowLoopback: cfg.AllowLoopback}
	addonHTTP := netguard.NewClient(policy, max(cfg.AddonTimeout, cfg.AddonSlowTimeout)+5*time.Second)
	mediaHTTP := netguard.NewClient(policy, 0) // long-lived media streams: contexts bound them
	subsHTTP := netguard.NewClient(policy, 30*time.Second)

	// The channels by country: Vision's own add-on, answered inside the process.
	world := worldtv.New(cfg.WorldTVURL, worldtv.DefaultLogos, netguard.NewClient(policy, 90*time.Second), log.With("component", "worldtv"))
	if world.Enabled() {
		addonHTTP.Transport = world.Transport(addonHTTP.Transport)
	}
	go world.Run(ctx)

	answers := cache.New[[]byte](cfg.CacheMaxEntries)
	restoreCatalogs(answers, filepath.Join(cfg.DataDir, "catalogs.cache"), log)
	client := stremio.NewClient(addonHTTP, answers, cfg.AddonTimeout)
	client.SlowTimeout = cfg.AddonSlowTimeout
	addonSvc := addons.NewService(st, client, cfg.DefaultAddons, cfg.RegistrySources, log.With("component", "addons"))
	authSvc := auth.NewService(st, cfg.JWTSecret, cfg.AccessTokenTTL, cfg.RefreshTokenTTL)
	signer := streaming.NewSigner(cfg.JWTSecret, cfg.StreamTokenTTL)

	var torrents *streaming.TorrentEngine
	if cfg.TorrentEnabled {
		torrents = startTorrents(cfg, log)
		if torrents != nil {
			defer torrents.Close()
		}
	} else {
		log.Info("torrent streaming disabled")
	}

	var transcoder *streaming.Transcoder
	if cfg.TranscodeEnabled {
		transcoder = streaming.NewTranscoder(cfg.FFmpegPath, cfg.FFprobePath, cfg.InternalURL, cfg.TranscodeVideo, 2, log.With("component", "transcode"))
		if transcoder == nil {
			log.Warn("ffmpeg/ffprobe not found: transcoding disabled")
		} else {
			defer transcoder.Close()
			log.Info("transcoding enabled", "ffmpeg", transcoder.Version(), "videoTranscode", cfg.TranscodeVideo)
		}
	}

	bootstrapAdmin(ctx, cfg, st, addonSvc, log)
	if err := bootstrapSuperAdmin(ctx, cfg, authSvc, log); err != nil {
		return err
	}
	// Automatic ranking of the system add-ons per kind of content.
	router := routing.New()
	if raw, err := st.GetState(ctx, routingState); err == nil {
		if err := router.Restore([]byte(raw)); err != nil {
			log.Warn("routing stats not restored", "err", err)
		}
	}
	addonSvc.SetRouter(router)
	agg := aggregator.New(client, cfg.AddonTimeout, log.With("component", "aggregator"))
	agg.Router, agg.SoftTimeout, agg.BoardTimeout = router, cfg.StreamSoftTimeout, cfg.BoardTimeout
	agg.WarmTimeout = cfg.AddonSlowTimeout
	agg.CanPlay = func(st stremio.Stream) bool { return st.URL != "" || st.InfoHash != "" && cfg.TorrentEnabled }
	savingCtx, stopSaving := context.WithCancel(ctx)
	var saving sync.WaitGroup
	saving.Go(func() { saveRouting(savingCtx, st, router, log) })
	saving.Go(func() { keepCatalogs(savingCtx, answers, filepath.Join(cfg.DataDir, "catalogs.cache"), log) })
	defer func() { // save both one last time on the way out
		stopSaving()
		saving.Wait()
	}()

	go func() {
		addonSvc.SeedSystem(ctx, cfg.SystemAddons)
		addonSvc.UpgradeSystem(ctx, cfg.SystemAddons)
		addonSvc.RunHealthChecks(ctx, cfg.AddonCheckInterval)
	}()
	go warmCatalogs(ctx, cfg.WarmInterval, addonSvc, agg, log)

	tg := startTelegram(cfg, st, signer, torrents, transcoder, log.With("component", "telegram"))
	defer tg.Close()

	upd := updater.New(updater.Options{
		Image: cfg.UpdateImage, Dir: cfg.UpdateDir, Webhook: cfg.UpdateWebhook, Current: version.Version,
		AutoDefault: cfg.UpdateAuto, Repo: cfg.UpdateRepo, State: st, Log: log.With("component", "updater"),
	})
	go upd.Run(ctx)

	guide := epg.New(cfg.EPGURL, netguard.NewClient(policy, 90*time.Second), log.With("component", "epg"))
	go guide.Run(ctx)
	// Notifications of the games and shows picked in the guide (Web Push).
	notifier, err := push.New(ctx, st, netguard.NewClient(policy, 20*time.Second), guide, cfg.PublicURL, log.With("component", "push"))
	if err != nil {
		return fmt.Errorf("notifications: %w", err)
	}
	go notifier.Run(ctx)

	handler := httpapi.New(httpapi.Deps{
		Config: cfg, Store: st, Auth: authSvc, Addons: addonSvc, Router: router,
		Agg:     agg,
		Library: library.New(st), Client: client, Signer: signer, Torrents: torrents,
		Proxy:      streaming.NewProxy(mediaHTTP, signer),
		Subtitles:  streaming.NewSubtitleConverter(subsHTTP),
		Transcoder: transcoder, TMDB: tmdb.New(netguard.NewClient(policy, 15*time.Second), cfg.TMDBKeys), Trailers: trailers.New(netguard.NewClient(policy, 15*time.Second)), Telegram: tg, Updater: upd, Guide: guide, World: world, Push: notifier,
		Log: log, StartedAt: time.Now(), Stopping: ctx.Done(),
	})

	go backgroundJobs(ctx, cfg, st, addonSvc, log)

	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
		// No WriteTimeout: media responses can last for hours.
	}
	errc := make(chan error, 1)
	go func() {
		log.Info("HTTP server listening", "addr", cfg.Addr, "docs", "/api/docs")
		errc <- srv.ListenAndServe()
	}()

	select {
	case err := <-errc:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
		log.Info("shutting down")
	}
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Warn("forced shutdown", "err", err)
		_ = srv.Close()
	}
	return nil
}

const routingState = "routing_stats"

// startTelegram builds the Telegram archive. The bot, the channel and the
// MTProto pair are set in the panel (Telegram tab); the VISION_TELEGRAM_*
// variables only fill them in until the panel saves its own.
func startTelegram(cfg *config.Config, st *store.Store, signer *streaming.Signer, torrents *streaming.TorrentEngine, tc *streaming.Transcoder, log *slog.Logger) *telegram.Service {
	tcfg := telegram.Config{MaxBytes: cfg.TelegramMaxBytes}
	// The link the original source of a row is read from, and what its name says.
	source := func(f *store.TelegramFile) (string, streaming.Info, error) {
		var stream stremio.Stream
		if err := json.Unmarshal([]byte(f.Source), &stream); err != nil {
			return "", streaming.Info{}, fmt.Errorf("fonte inválida: %w", err)
		}
		pb := signer.Describe(stream, streaming.DescribeOptions{VideoID: f.VideoID, TorrentEnabled: torrents != nil, TranscodeEnabled: true})
		src := pb.URL
		if !strings.HasPrefix(src, "/api/stream/") {
			src = pb.ProxyURL
		}
		if pb.Kind == streaming.KindHLS {
			return "", streaming.Info{}, errors.New("transmissões ao vivo (HLS) não são arquivadas")
		}
		if !strings.HasPrefix(src, "/api/stream/") || strings.HasPrefix(src, "/api/stream/telegram/") {
			return "", streaming.Info{}, fmt.Errorf("esta fonte não pode ser arquivada (%s)", pb.Kind)
		}
		return src, streaming.ParseInfo(stream), nil
	}
	prepare := func(ctx context.Context, f *store.TelegramFile, o telegram.PrepareOptions) (*telegram.Prepared, error) {
		if tc == nil {
			return nil, errors.New("o ffmpeg não está instalado no servidor")
		}
		opts := streaming.ArchiveOptions{MaxPart: o.MaxPart, Convert: o.Convert, Try: o.Try, Original: f.Original, Alone: o.Alone}
		// A video in the old parts (pieces of one MP4) is redone from the
		// channel itself: the original source is not downloaded again.
		if f.LegacyParts() && !o.Original {
			pb := signer.Describe(stremio.Stream{URL: streaming.TelegramURL(f.ID, 0)}, streaming.DescribeOptions{})
			return archivePrepared(tc.OpenArchive(ctx, pb.URL, opts))
		}
		src, info, err := source(f)
		if err != nil {
			return nil, err
		}
		opts.Dubbed = info.Dubbed()
		return archivePrepared(tc.OpenArchive(ctx, src, opts))
	}
	svc := telegram.New(tcfg, st, nil, prepare, log)
	svc.SetFactory(func(c telegram.Credentials) (telegram.Client, error) {
		return telegram.NewMTProto(c.APIID, c.APIHash, c.BotToken, c.ChannelID, st, log)
	})
	// The videos sent before the archive kept their language have the first
	// audio track of the source: its name says which, or the file does.
	svc.SetLinguist(func(ctx context.Context, f *store.TelegramFile) ([]string, error) {
		src, info, err := source(f)
		if err != nil {
			return nil, err
		}
		if l := info.FirstAudio(); l != "" {
			return []string{l}, nil
		}
		if tc == nil {
			return nil, errors.New("o ffmpeg não está instalado no servidor")
		}
		probe, err := tc.Probe(ctx, src)
		if err != nil {
			return nil, err
		}
		if l := probe.FirstAudio(); l != "" {
			return []string{l}, nil
		}
		return nil, errors.New("a fonte não tem áudio")
	})
	// Credentials saved in the panel win; the stack variables are only the start.
	stack := telegram.Credentials{BotToken: cfg.TelegramBotToken, ChannelID: cfg.TelegramChannelID, APIID: cfg.TelegramAPIID, APIHash: cfg.TelegramAPIHash}
	if err := svc.Boot(context.Background(), stack); err != nil {
		log.Warn("telegram archive disabled", "err", err)
	}
	if svc.Configured() {
		log.Info("telegram archive enabled", "source", svc.CredentialsView(context.Background()).Source)
	}
	return svc
}

// archivePrepared hands the MP4s ffmpeg is making to the Telegram queue.
func archivePrepared(a *streaming.Archive, err error) (*telegram.Prepared, error) {
	if err != nil {
		return nil, err
	}
	return &telegram.Prepared{Count: a.Count, Size: a.Size, Audio: a.Audio, Width: a.Width, Height: a.Height, Duration: a.Duration,
		Next: func(ctx context.Context) (*telegram.PreparedPart, error) {
			p, err := a.Next(ctx)
			if err != nil {
				return nil, err
			}
			return &telegram.PreparedPart{File: p.File, Ready: func(ctx context.Context) (float64, []byte, error) {
				d, err := p.Duration()
				return d, p.Thumb(ctx), err
			}}, nil
		},
		Finish: a.Finish, Close: a.Close,
	}, nil
}

// warmCatalogs keeps the catalogs of the system add-ons (what every user's
// home and section screens show) in the cache, so screens open at once.
func warmCatalogs(ctx context.Context, every time.Duration, addonSvc *addons.Service, agg *aggregator.Aggregator, log *slog.Logger) {
	if every <= 0 {
		return
	}
	t := time.NewTimer(3 * time.Second)
	defer t.Stop()
	first := true
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			list, err := addonSvc.SystemEnabled(ctx)
			if err == nil {
				start := time.Now()
				rows := agg.WarmBoard(ctx, list)
				log.Debug("catalogs warmed", "rows", rows, "took", time.Since(start).Round(time.Millisecond))
			}
			if first { // again once a new install has its first add-on manifests in
				first = false
				t.Reset(min(every, 20*time.Second))
				continue
			}
			t.Reset(every)
		}
	}
}

// catalogsMax bounds the catalogs kept on disk between restarts.
const catalogsMax = 48 << 20

// restoreCatalogs brings back the catalogs and title pages of the last run:
// after an update of the server the screens still open at once, while fresh
// copies come in the background.
func restoreCatalogs(c *cache.Cache[[]byte], path string, log *slog.Logger) {
	f, err := os.Open(path)
	if err != nil {
		return // first run
	}
	defer f.Close()
	z, err := gzip.NewReader(bufio.NewReader(f))
	if err == nil {
		var n int
		if n, err = c.Restore(z); err == nil {
			log.Info("catalogs restored from the last run", "entries", n)
			return
		}
		log.Warn("catalogs of the last run only partly restored", "entries", n, "err", err)
		return
	}
	log.Warn("catalogs of the last run not restored", "err", err)
}

// keepCatalogs saves them every half hour and on shutdown. Only the owner can
// read the file: like the database, it has the add-on addresses.
func keepCatalogs(ctx context.Context, c *cache.Cache[[]byte], path string, log *slog.Logger) {
	save := func() error {
		f, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+".*")
		if err != nil {
			return err
		}
		defer os.Remove(f.Name())
		z, _ := gzip.NewWriterLevel(f, gzip.BestSpeed)
		_, err = c.Snapshot(z, func(b []byte) int { return len(b) }, catalogsMax)
		if err = errors.Join(err, z.Close(), f.Close()); err != nil {
			return err
		}
		return os.Rename(f.Name(), path)
	}
	t := time.NewTicker(30 * time.Minute)
	defer t.Stop()
	for {
		done := false
		select {
		case <-t.C:
		case <-ctx.Done():
			done = true
		}
		if err := save(); err != nil {
			log.Warn("save catalogs", "err", err)
		}
		if done {
			return
		}
	}
}

// saveRouting persists the add-on ranking every 2 minutes and on shutdown.
func saveRouting(ctx context.Context, st *store.Store, r *routing.Tracker, log *slog.Logger) {
	save := func(c context.Context) {
		if err := st.SetState(c, routingState, string(r.Snapshot())); err != nil {
			log.Warn("save routing stats", "err", err)
		}
	}
	t := time.NewTicker(2 * time.Minute)
	defer t.Stop()
	for {
		select {
		case <-t.C:
			save(ctx)
		case <-ctx.Done():
			c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			save(c)
			cancel()
			return
		}
	}
}

func startTorrents(cfg *config.Config, log *slog.Logger) *streaming.TorrentEngine {
	tcfg := streaming.TorrentConfig{
		ListenPort: cfg.TorrentPort, NoUpload: cfg.TorrentNoUpload, UploadLimit: cfg.TorrentUploadLimit, MaxConns: cfg.TorrentMaxConns,
		IdleTimeout: cfg.TorrentIdleTimeout, MetaTimeout: cfg.TorrentMetaTimeout, Memory: cfg.TorrentMemory,
	}
	tlog := log.With("component", "torrent")
	e, err := streaming.NewTorrentEngine(tcfg, tlog)
	if err != nil && cfg.TorrentPort != 0 {
		log.Warn("torrent port unavailable, using a random port", "port", cfg.TorrentPort, "err", err)
		tcfg.ListenPort = 0
		e, err = streaming.NewTorrentEngine(tcfg, tlog)
	}
	if err != nil {
		log.Error("torrent engine failed to start: torrent streaming disabled", "err", err)
		return nil
	}
	_, limit := e.Memory()
	log.Info("torrent engine started", "port", e.ListenPort(), "memoryMB", limit>>20)
	return e
}

// bootstrapSuperAdmin syncs the super admin defined in the stack.
func bootstrapSuperAdmin(ctx context.Context, cfg *config.Config, authSvc *auth.Service, log *slog.Logger) error {
	if cfg.SuperAdminEmail == "" && cfg.SuperAdminPassword == "" {
		log.Warn("no super admin configured: set VISION_SUPERADMIN_EMAIL and VISION_SUPERADMIN_PASSWORD to manage the system add-ons")
		return nil
	}
	if cfg.SuperAdminEmail == "" || cfg.SuperAdminPassword == "" {
		return errors.New("set both VISION_SUPERADMIN_EMAIL and VISION_SUPERADMIN_PASSWORD")
	}
	u, res, err := authSvc.EnsureSuperAdmin(ctx, cfg.SuperAdminEmail, cfg.SuperAdminPassword)
	if err != nil {
		return fmt.Errorf("super admin: %w", err)
	}
	log.Info("super admin ready", "email", u.Email, "created", res.Created, "passwordUpdated", res.PasswordUpdated)
	return nil
}

// bootstrapAdmin creates the administrator from VISION_ADMIN_EMAIL/PASSWORD.
func bootstrapAdmin(ctx context.Context, cfg *config.Config, st *store.Store, addonSvc *addons.Service, log *slog.Logger) {
	if cfg.AdminEmail == "" || cfg.AdminPassword == "" {
		return
	}
	email, err := auth.NormalizeEmail(cfg.AdminEmail)
	if err != nil {
		log.Error("invalid VISION_ADMIN_EMAIL", "err", err)
		return
	}
	if _, err := st.GetUserByEmail(ctx, email); err == nil {
		return // already exists: the password is not overwritten
	}
	hash, err := auth.HashPassword(cfg.AdminPassword)
	if err != nil {
		log.Error("invalid VISION_ADMIN_PASSWORD", "err", err)
		return
	}
	name, _, _ := strings.Cut(email, "@")
	u := &store.User{ID: auth.NewID(), Email: email, Name: name, PasswordHash: hash, Role: store.RoleAdmin}
	if err := st.CreateUser(ctx, u); err != nil {
		log.Error("create admin", "err", err)
		return
	}
	log.Info("administrator created", "email", email)
	go func() {
		ictx, cancel := context.WithTimeout(context.Background(), cfg.AddonTimeout+10*time.Second)
		defer cancel()
		addonSvc.InstallDefaults(ictx, u.ID)
	}()
}

// backgroundJobs syncs the community registry and cleans expired tokens.
func backgroundJobs(ctx context.Context, cfg *config.Config, st *store.Store, addonSvc *addons.Service, log *slog.Logger) {
	cleanup := time.NewTicker(time.Hour)
	defer cleanup.Stop()
	var syncC <-chan time.Time
	if cfg.RegistrySyncInterval > 0 && len(cfg.RegistrySources) > 0 {
		t := time.NewTicker(cfg.RegistrySyncInterval)
		defer t.Stop()
		syncC = t.C
		// First sync shortly after start, so startup is not slowed down.
		go func() {
			select {
			case <-time.After(10 * time.Second):
				sctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
				defer cancel()
				addonSvc.SyncCommunity(sctx)
			case <-ctx.Done():
			}
		}()
	}
	for {
		select {
		case <-ctx.Done():
			return
		case <-cleanup.C:
			if err := st.PurgePanelData(ctx, cfg.PanelRetention); err != nil {
				log.Warn("panel data cleanup failed", "err", err)
			}
			if n, err := st.DeleteExpiredTokens(ctx); err != nil {
				log.Warn("token cleanup failed", "err", err)
			} else if n > 0 {
				log.Debug("expired refresh tokens deleted", "count", n)
			}
		case <-syncC:
			sctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
			addonSvc.SyncCommunity(sctx)
			cancel()
		}
	}
}
