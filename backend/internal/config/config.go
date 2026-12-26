// Package config loads the server configuration from environment variables.
//
// Every option has a sane default so `vision` can start with zero configuration;
// see README.md for the full table.
package config

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/dhqdev/vision/backend/internal/worldtv"
)

// Config holds every runtime option of the server.
type Config struct {
	Addr        string // HTTP listen address, e.g. ":8080"
	PublicURL   string // externally reachable base URL (optional, used for absolute links)
	InternalURL string // base URL ffmpeg uses to reach this server (loopback)
	DataDir     string
	DBPath      string
	WebDir      string // optional: serve the built frontend (SPA) from this directory

	LogLevel  string
	LogFormat string

	JWTSecret          []byte
	AccessTokenTTL     time.Duration
	RefreshTokenTTL    time.Duration
	AllowRegistration  bool
	AdminEmail         string // optional regular admin created at boot
	AdminPassword      string
	SuperAdminEmail    string // super admin (stack): manages the system add-ons
	SuperAdminPassword string
	CORSOrigins        []string
	TrustProxy         bool
	StreamTokenTTL     time.Duration
	AuthRatePerMinute  int
	APIRatePerMinute   int
	MaxRequestBodySize int64

	AddonTimeout         time.Duration
	AddonSlowTimeout     time.Duration // a slow add-on keeps loading in the background up to this, into the cache
	AllowPrivateNetworks bool
	AllowLoopback        bool
	DefaultAddons        []string // personal add-ons installed for new accounts
	SystemAddons         []string // system add-ons installed on first boot (registry ids or URLs)
	AddonCheckInterval   time.Duration
	StreamSoftTimeout    time.Duration // answer with the streams found so far after this (0 waits for every add-on)
	BoardTimeout         time.Duration // home/section rows answer after this; slower catalogs come as "pending" (0 waits for all)
	WarmInterval         time.Duration // pre-loads the catalogs of the system add-ons into the cache (0 disables)
	TMDBKeys             []string      // TMDB API keys (server side only): posters, pt-BR synopsis, cast, trailers
	RegistrySources      []string
	RegistrySyncInterval time.Duration
	CacheMaxEntries      int

	TorrentEnabled     bool
	TorrentPort        int
	TorrentDir         string // where older versions kept films: only cleaned
	TorrentIdleTimeout time.Duration
	TorrentMemory      int64 // memory for the pieces being played (0: by the size of the machine)
	TorrentNoUpload    bool
	TorrentMaxConns    int
	// TorrentUploadLimit caps what is sent to other peers, in bytes per
	// second (0: no cap). Uploading costs CPU and bandwidth on the server.
	TorrentUploadLimit int64
	TorrentMetaTimeout time.Duration

	FFmpegPath       string
	FFprobePath      string
	TranscodeEnabled bool
	TranscodeVideo   bool

	// Painel do super admin.
	Admin2FARequired   bool          // the panel asks every super admin to turn on the authenticator app
	Admin2FARemembered time.Duration // remembered devices skip the code while used within this (0 disables)
	UpdateRepo         string        // GitHub "owner/repo" with the release notes shown in the panel
	UpdateImage        string        // image whose published tags (GitHub Packages) say if there is a new version
	UpdateDir          string        // folder shared with the vision-updater service of the stack
	UpdateAuto         bool          // applies new versions by itself
	EPGURL             string        // folder with guia.txt + epg.json (TV program guide); "" = off
	WorldTVURL         string        // folder with the Famelack dataset (channels by country); "" = off
	UpdateWebhook      string        // optional: POSTed to update the stack (Portainer service/stack webhook)
	PanelRetention     time.Duration // access logs, playback sessions and errors older than this are purged

	// Arquivo no Telegram (MTProto como bot). O painel guarda as credenciais;
	// estas variáveis só preenchem até o painel salvar as dele.
	TelegramBotToken  string
	TelegramChannelID string
	TelegramAPIID     int
	TelegramAPIHash   string
	TelegramMaxBytes  int64 // biggest file sent (bots: 2000 MB)
}

// DefaultAddonIDs are personal add-ons installed for every new user. Empty by
// default: everyone already gets the system add-ons managed by the super admin.
var DefaultAddonIDs = []string{}

// DefaultSystemAddons are installed once, on the first boot, as system add-ons
// (active for every user). Order matters: the first add-on with "meta" answers
// details pages, so Cinemeta comes first. The super admin changes the list in
// the panel afterwards.
var DefaultSystemAddons = []string{
	// catalogs and details
	"cinemeta",
	"tmdb",
	"streaming-catalogs",
	"anime-kitsu",
	"anime-catalogs",
	"opensubtitles-v3",
	// movies and series (several sources: when one fails the next one answers)
	"torrentio",
	"comet",
	"peerflix",
	"torrentsdb",
	"brazuca-torrents",
	"fenixflix",
	"public-domain-movies",
	// live TV
	"pluto-tv",
	"tvvio",
	"tvplay",
	"guirepo-tv",
	"ntc-tv",
	worldtv.AddonID,
	"iptv-org",
	"stremtv-us",
	"all-iptv",
	"nuvio-live-sports",
	"iracemaflix",
}

// DefaultTMDBKey is the reserve TMDB key (the same one the Ovion app uses):
// used after the keys of VISION_TMDB_KEY, or alone when none is set.
// VISION_TMDB_KEY=off disables TMDB.
const DefaultTMDBKey = "15d2ea6d0dc1d476efbca3eba2b9bbfb"

func tmdbKeys() []string {
	raw := strings.TrimSpace(env("VISION_TMDB_KEY", ""))
	if strings.EqualFold(raw, "off") || raw == "0" || strings.EqualFold(raw, "false") {
		return nil
	}
	keys := []string{}
	for _, k := range strings.Split(raw+","+env("VISION_TMDB_KEY_RESERVE", DefaultTMDBKey), ",") {
		if k = strings.TrimSpace(k); k != "" && !slices.Contains(keys, k) {
			keys = append(keys, k)
		}
	}
	return keys
}

// DefaultRegistrySources are the community add-on collections Stremio itself uses.
var DefaultRegistrySources = []string{
	"https://v3-cinemeta.strem.io/addon_catalog/all/community.json",
	"https://api.strem.io/addonscollection.json",
}

// Load reads the configuration from the environment.
func Load() (*Config, error) {
	c := &Config{
		Addr:      env("VISION_ADDR", ":8080"),
		PublicURL: strings.TrimRight(env("VISION_PUBLIC_URL", ""), "/"),
		DataDir:   env("VISION_DATA_DIR", "./data"),
		WebDir:    env("VISION_WEB_DIR", ""),
		LogLevel:  strings.ToLower(env("VISION_LOG_LEVEL", "info")),
		LogFormat: strings.ToLower(env("VISION_LOG_FORMAT", "text")),

		AllowRegistration:  envBool("VISION_ALLOW_REGISTRATION", true),
		AdminEmail:         strings.TrimSpace(env("VISION_ADMIN_EMAIL", "")),
		AdminPassword:      env("VISION_ADMIN_PASSWORD", ""),
		SuperAdminEmail:    strings.TrimSpace(env("VISION_SUPERADMIN_EMAIL", "")),
		SuperAdminPassword: env("VISION_SUPERADMIN_PASSWORD", ""),
		CORSOrigins:        envList("VISION_CORS_ORIGINS", []string{"*"}),
		TrustProxy:         envBool("VISION_TRUST_PROXY", true),
		AuthRatePerMinute:  envInt("VISION_AUTH_RATE_PER_MINUTE", 20),
		APIRatePerMinute:   envInt("VISION_API_RATE_PER_MINUTE", 600),
		MaxRequestBodySize: envInt64("VISION_MAX_BODY_BYTES", 1<<20),

		AllowPrivateNetworks: envBool("VISION_ALLOW_PRIVATE_NETWORKS", true),
		AllowLoopback:        envBool("VISION_ALLOW_LOOPBACK", false),
		DefaultAddons:        envList("VISION_DEFAULT_ADDONS", DefaultAddonIDs),
		SystemAddons:         envList("VISION_SYSTEM_ADDONS", DefaultSystemAddons),
		RegistrySources:      envList("VISION_REGISTRY_SOURCES", DefaultRegistrySources),
		CacheMaxEntries:      envInt("VISION_CACHE_MAX_ENTRIES", 5000),
		TMDBKeys:             tmdbKeys(),

		TorrentEnabled:  envBool("VISION_TORRENT_ENABLED", true),
		TorrentPort:     envInt("VISION_TORRENT_PORT", 42069),
		TorrentNoUpload: envBool("VISION_TORRENT_NO_UPLOAD", false),
		TorrentMaxConns: envInt("VISION_TORRENT_MAX_CONNS", 55),

		FFmpegPath:     env("VISION_FFMPEG_PATH", "ffmpeg"),
		FFprobePath:    env("VISION_FFPROBE_PATH", "ffprobe"),
		TranscodeVideo: envBool("VISION_TRANSCODE_VIDEO", false),
	}

	var err error
	durations := []struct {
		dst  *time.Duration
		key  string
		def  string
		zero bool // whether 0 is allowed (disables the feature)
	}{
		{&c.AccessTokenTTL, "VISION_ACCESS_TOKEN_TTL", "1h", false},
		{&c.RefreshTokenTTL, "VISION_REFRESH_TOKEN_TTL", "720h", false},
		{&c.StreamTokenTTL, "VISION_STREAM_TOKEN_TTL", "6h", false},
		{&c.AddonTimeout, "VISION_ADDON_TIMEOUT", "15s", false},
		{&c.AddonSlowTimeout, "VISION_ADDON_SLOW_TIMEOUT", "45s", false},
		{&c.RegistrySyncInterval, "VISION_REGISTRY_SYNC_INTERVAL", "12h", true},
		{&c.AddonCheckInterval, "VISION_ADDON_CHECK_INTERVAL", "10m", true},
		{&c.StreamSoftTimeout, "VISION_STREAM_SOFT_TIMEOUT", "4s", true},
		{&c.BoardTimeout, "VISION_BOARD_TIMEOUT", "3s", true},
		{&c.WarmInterval, "VISION_WARM_INTERVAL", "10m", true},
		{&c.TorrentIdleTimeout, "VISION_TORRENT_IDLE_TIMEOUT", "5m", false},
		{&c.TorrentMetaTimeout, "VISION_TORRENT_META_TIMEOUT", "60s", false},
	}
	for _, d := range durations {
		v, perr := time.ParseDuration(env(d.key, d.def))
		if perr != nil || v < 0 || (v == 0 && !d.zero) {
			return nil, fmt.Errorf("invalid duration for %s", d.key)
		}
		*d.dst = v
	}

	// VISION_TORRENT_MAX_CACHE and VISION_TORRENT_KEEP_FILES are of the time
	// torrents were on disk: a stack that still sets them keeps working.
	if mem := env("VISION_TORRENT_MEMORY", "auto"); !strings.EqualFold(mem, "auto") {
		if c.TorrentMemory, err = ParseSize(mem); err != nil || c.TorrentMemory < 32<<20 {
			return nil, errors.New("invalid VISION_TORRENT_MEMORY: use \"auto\" or a size of at least 32MB")
		}
	}
	if up := env("VISION_TORRENT_UPLOAD_LIMIT", "2MiB"); up != "0" {
		if c.TorrentUploadLimit, err = ParseSize(up); err != nil {
			return nil, fmt.Errorf("invalid VISION_TORRENT_UPLOAD_LIMIT: %w", err)
		}
	}

	if err := os.MkdirAll(c.DataDir, 0o755); err != nil {
		return nil, fmt.Errorf("create data dir: %w", err)
	}
	c.DBPath = env("VISION_DB_PATH", filepath.Join(c.DataDir, "vision.db"))
	c.TorrentDir = env("VISION_TORRENT_DIR", filepath.Join(c.DataDir, "torrents"))

	secret := env("VISION_JWT_SECRET", "")
	if secret == "" {
		if secret, err = loadOrCreateSecret(filepath.Join(c.DataDir, "secret.key")); err != nil {
			return nil, err
		}
	}
	if len(secret) < 32 {
		return nil, errors.New("VISION_JWT_SECRET must have at least 32 characters")
	}
	c.JWTSecret = []byte(secret)

	port := "8080"
	if _, p, splitErr := net.SplitHostPort(c.Addr); splitErr == nil && p != "" {
		port = p
	}
	c.InternalURL = strings.TrimRight(env("VISION_INTERNAL_URL", "http://127.0.0.1:"+port), "/")

	c.Admin2FARequired = envBool("VISION_ADMIN_2FA_REQUIRED", false)
	c.Admin2FARemembered = time.Duration(envInt("VISION_ADMIN_2FA_REMEMBER_DAYS", 30)) * 24 * time.Hour
	if c.Admin2FARemembered < 0 {
		c.Admin2FARemembered = 0
	}
	c.UpdateRepo = strings.Trim(env("VISION_UPDATE_REPO", "dhqdev/vision"), "/ ")
	c.UpdateWebhook = strings.TrimSpace(env("VISION_UPDATE_WEBHOOK", ""))
	c.UpdateImage = strings.TrimSpace(env("VISION_UPDATE_IMAGE", "ghcr.io/dhqdev/vision-api"))
	c.UpdateDir = strings.TrimSpace(env("VISION_UPDATE_DIR", filepath.Join(c.DataDir, "updater")))
	c.UpdateAuto = envBool("VISION_AUTO_UPDATE", true)
	c.EPGURL = strings.TrimSpace(env("VISION_EPG_URL", "https://canais-saimo.pages.dev/"))
	if strings.EqualFold(c.EPGURL, "off") {
		c.EPGURL = ""
	}
	c.WorldTVURL = strings.TrimSpace(env("VISION_WORLD_TV_URL", worldtv.DefaultBase))
	if strings.EqualFold(c.WorldTVURL, "off") {
		c.WorldTVURL = ""
		c.SystemAddons = slices.DeleteFunc(slices.Clone(c.SystemAddons), func(a string) bool { return a == worldtv.AddonID })
	}
	c.PanelRetention = time.Duration(envInt("VISION_PANEL_RETENTION_DAYS", 180)) * 24 * time.Hour
	if c.PanelRetention < 7*24*time.Hour {
		c.PanelRetention = 7 * 24 * time.Hour
	}
	c.TelegramBotToken = strings.TrimSpace(env("VISION_TELEGRAM_BOT_TOKEN", ""))
	c.TelegramChannelID = strings.TrimSpace(env("VISION_TELEGRAM_CHANNEL_ID", ""))
	c.TelegramAPIID = envInt("VISION_TELEGRAM_API_ID", 0)
	c.TelegramAPIHash = strings.TrimSpace(env("VISION_TELEGRAM_API_HASH", ""))
	if c.TelegramMaxBytes, err = ParseSize(env("VISION_TELEGRAM_MAX_SIZE", "2000MiB")); err != nil || c.TelegramMaxBytes <= 0 {
		return nil, fmt.Errorf("invalid VISION_TELEGRAM_MAX_SIZE")
	}

	switch strings.ToLower(env("VISION_TRANSCODE_ENABLED", "auto")) {
	case "false", "0", "no", "off":
		c.TranscodeEnabled = false
	default:
		c.TranscodeEnabled = true // "auto": enabled when ffmpeg is found at startup
	}
	return c, nil
}

// loadOrCreateSecret persists a random secret so tokens survive restarts.
func loadOrCreateSecret(path string) (string, error) {
	if b, err := os.ReadFile(path); err == nil && len(strings.TrimSpace(string(b))) >= 32 {
		return strings.TrimSpace(string(b)), nil
	}
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	s := hex.EncodeToString(buf)
	if err := os.WriteFile(path, []byte(s+"\n"), 0o600); err != nil {
		return "", fmt.Errorf("write secret: %w", err)
	}
	return s, nil
}

// ParseSize parses human sizes such as "512MB", "10GB", "1.5GiB" or a raw byte count.
func ParseSize(s string) (int64, error) {
	s = strings.TrimSpace(strings.ToUpper(s))
	if s == "" || s == "0" {
		return 0, nil
	}
	units := []struct {
		suffix string
		mult   float64
	}{
		{"TIB", 1 << 40}, {"GIB", 1 << 30}, {"MIB", 1 << 20}, {"KIB", 1 << 10},
		{"TB", 1e12}, {"GB", 1e9}, {"MB", 1e6}, {"KB", 1e3},
		{"T", 1 << 40}, {"G", 1 << 30}, {"M", 1 << 20}, {"K", 1 << 10}, {"B", 1},
	}
	for _, u := range units {
		if strings.HasSuffix(s, u.suffix) {
			n, err := strconv.ParseFloat(strings.TrimSpace(strings.TrimSuffix(s, u.suffix)), 64)
			if err != nil || n < 0 {
				return 0, fmt.Errorf("bad size %q", s)
			}
			return int64(n * u.mult), nil
		}
	}
	n, err := strconv.ParseInt(s, 10, 64)
	if err != nil || n < 0 {
		return 0, fmt.Errorf("bad size %q", s)
	}
	return n, nil
}

func env(key, def string) string {
	if v, ok := os.LookupEnv(key); ok && strings.TrimSpace(v) != "" {
		return v
	}
	return def
}

func envBool(key string, def bool) bool {
	v := strings.ToLower(strings.TrimSpace(os.Getenv(key)))
	switch v {
	case "1", "true", "yes", "on":
		return true
	case "0", "false", "no", "off":
		return false
	}
	return def
}

func envInt(key string, def int) int {
	if n, err := strconv.Atoi(strings.TrimSpace(os.Getenv(key))); err == nil {
		return n
	}
	return def
}

func envInt64(key string, def int64) int64 {
	if n, err := strconv.ParseInt(strings.TrimSpace(os.Getenv(key)), 10, 64); err == nil {
		return n
	}
	return def
}

func envList(key string, def []string) []string {
	v, ok := os.LookupEnv(key)
	if !ok {
		return append([]string(nil), def...)
	}
	var out []string
	for _, p := range strings.Split(v, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}
