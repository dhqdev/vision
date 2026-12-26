// Package addons manages each user's add-on collection and the add-on
// registry (curated + community collections).
package addons

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/dhqdev/vision/backend/internal/routing"
	"github.com/dhqdev/vision/backend/internal/store"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

// Errors returned by the service.
var (
	ErrProtected = errors.New("this add-on is protected and cannot be removed or disabled")
	ErrNotFound  = errors.New("add-on not installed")
	// ErrUnknownRegistry is returned for an unknown registry id.
	ErrUnknownRegistry = errors.New("unknown registry add-on")
	// ErrNoPublicInstance is returned for self-hosted registry add-ons.
	ErrNoPublicInstance = errors.New("this add-on has no public instance: host or configure your own and install it by URL")
)

// Installed is an add-on of a user's collection, with its parsed manifest.
type Installed struct {
	Key          string            `json:"key"`
	TransportURL string            `json:"transportUrl"`
	Manifest     *stremio.Manifest `json:"manifest"`
	RegistryID   string            `json:"registryId,omitempty"`
	Official     bool              `json:"official"`
	Protected    bool              `json:"protected"`
	Enabled      bool              `json:"enabled"`
	Position     int               `json:"position"`
	ConfigureURL string            `json:"configureUrl,omitempty"`
	System       bool              `json:"system,omitempty"`  // managed by the super admin, active for everyone
	Section      string            `json:"section,omitempty"` // app section forced by the super admin ("" = automatic)
	InstalledAt  time.Time         `json:"installedAt"`
	UpdatedAt    time.Time         `json:"updatedAt"`
}

// Service implements add-on management.
type Service struct {
	store    *store.Store
	client   *stremio.Client
	defaults []string
	sources  []string
	log      *slog.Logger

	syncMu   sync.Mutex
	lastSync []SyncResult

	checkMu  sync.Mutex // one system health pass at a time
	regMu    sync.Mutex
	regCheck *RegistryCheck

	router *routing.Tracker // ranking fed by the health checks (optional)
}

// SetRouter makes health checks feed the automatic add-on ranking.
func (s *Service) SetRouter(r *routing.Tracker) { s.router = r }

// NewService creates the service.
func NewService(s *store.Store, c *stremio.Client, defaults, sources []string, log *slog.Logger) *Service {
	return &Service{store: s, client: c, defaults: defaults, sources: sources, log: log}
}

// KeyFor derives the stable key of an add-on from its transport URL.
func KeyFor(transportURL string) string {
	sum := sha256.Sum256([]byte(transportURL))
	return hex.EncodeToString(sum[:8])
}

func toInstalled(a store.UserAddon) (Installed, error) {
	var m stremio.Manifest
	if err := json.Unmarshal([]byte(a.Manifest), &m); err != nil {
		return Installed{}, fmt.Errorf("stored manifest for %s is corrupt: %w", a.Key, err)
	}
	in := Installed{
		Key: a.Key, TransportURL: a.TransportURL, Manifest: &m, RegistryID: a.RegistryID,
		Official: a.Official, Protected: a.Protected, Enabled: a.Enabled, Position: a.Position,
		InstalledAt: a.InstalledAt, UpdatedAt: a.UpdatedAt,
	}
	if m.BehaviorHints.Configurable || m.BehaviorHints.ConfigurationRequired {
		in.ConfigureURL = stremio.ConfigureURL(a.TransportURL)
	}
	return in, nil
}

// List returns the user's collection in order.
func (s *Service) List(ctx context.Context, userID string) ([]Installed, error) {
	rows, err := s.store.ListUserAddons(ctx, userID)
	if err != nil {
		return nil, err
	}
	out := make([]Installed, 0, len(rows))
	for _, r := range rows {
		in, err := toInstalled(r)
		if err != nil {
			s.log.Warn("skipping add-on with corrupt manifest", "user", userID, "key", r.Key)
			continue
		}
		out = append(out, in)
	}
	return out, nil
}

// Enabled returns the add-ons active for the user, in order: first the system
// add-ons (managed by the super admin, for everyone), then the user's own
// enabled add-ons that are not already in the system list.
func (s *Service) Enabled(ctx context.Context, userID string) ([]Installed, error) {
	out, err := s.systemInstalled(ctx)
	if err != nil {
		return nil, err
	}
	seen := make(map[string]bool, len(out))
	for _, a := range out {
		seen[a.Key] = true
	}
	all, err := s.List(ctx, userID)
	if err != nil {
		return nil, err
	}
	for _, a := range all {
		if a.Enabled && !seen[a.Key] {
			out = append(out, a)
		}
	}
	return out, nil
}

// Resolve returns an add-on active for the user by key: a system add-on or
// one of the user's own.
func (s *Service) Resolve(ctx context.Context, userID, key string) (*Installed, error) {
	sys, err := s.systemInstalled(ctx)
	if err != nil {
		return nil, err
	}
	for i := range sys {
		if sys[i].Key == key {
			return &sys[i], nil
		}
	}
	return s.Get(ctx, userID, key)
}

// Get returns one installed add-on.
func (s *Service) Get(ctx context.Context, userID, key string) (*Installed, error) {
	a, err := s.store.GetUserAddon(ctx, userID, key)
	if errors.Is(err, store.ErrNotFound) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	in, err := toInstalled(*a)
	return &in, err
}

// InspectResult is the preview of an add-on before installing it.
type InspectResult struct {
	TransportURL string             `json:"transportUrl"`
	Key          string             `json:"key"`
	Manifest     *stremio.Manifest  `json:"manifest,omitempty"`
	Lint         stremio.LintResult `json:"lint"`
	Installed    bool               `json:"installed"`
	ConfigureURL string             `json:"configureUrl,omitempty"`
	Registry     *RegistryEntry     `json:"registry,omitempty"`
}

// Inspect fetches and validates a manifest without installing it.
func (s *Service) Inspect(ctx context.Context, userID, rawURL string) (*InspectResult, error) {
	u, err := stremio.NormalizeTransportURL(rawURL)
	if err != nil {
		return nil, err
	}
	m, _, lint, err := s.client.FetchManifest(ctx, u)
	res := &InspectResult{TransportURL: u, Key: KeyFor(u), Manifest: m, Lint: lint}
	if e, ok := CuratedByURL(u); ok {
		res.Registry = &e
	}
	if _, gerr := s.store.GetUserAddon(ctx, userID, res.Key); gerr == nil {
		res.Installed = true
	}
	if m != nil && (m.BehaviorHints.Configurable || m.BehaviorHints.ConfigurationRequired) {
		res.ConfigureURL = stremio.ConfigureURL(u)
	}
	if err != nil {
		return res, err
	}
	return res, nil
}

// Install adds (or upgrades) an add-on from its URL.
func (s *Service) Install(ctx context.Context, userID, rawURL string) (*Installed, error) {
	u, err := stremio.NormalizeTransportURL(rawURL)
	if err != nil {
		return nil, err
	}
	m, raw, _, err := s.client.FetchManifest(ctx, u)
	if err != nil {
		return nil, err
	}
	compact, err := json.Marshal(json.RawMessage(raw))
	if err != nil {
		compact, _ = json.Marshal(m)
	}
	ua := &store.UserAddon{UserID: userID, Key: KeyFor(u), TransportURL: u, Manifest: string(compact), Enabled: true}
	if e, ok := CuratedByURL(u); ok {
		ua.RegistryID, ua.Official, ua.Protected = e.ID, e.Official, e.Protected
	}
	if err := s.store.UpsertUserAddon(ctx, ua); err != nil {
		return nil, err
	}
	s.log.Info("add-on installed", "user", userID, "addon", m.ID, "url", stremio.RedactURL(u))
	return s.Get(ctx, userID, ua.Key)
}

// InstallFromRegistry installs a curated add-on by registry id.
func (s *Service) InstallFromRegistry(ctx context.Context, userID, registryID string) (*Installed, error) {
	e, ok := CuratedByID(registryID)
	if !ok {
		return nil, fmt.Errorf("%w: %q", ErrUnknownRegistry, registryID)
	}
	if e.TransportURL == "" {
		return nil, fmt.Errorf("%s: %w", e.Name, ErrNoPublicInstance)
	}
	return s.Install(ctx, userID, e.TransportURL)
}

// Uninstall removes an add-on (protected ones are refused).
func (s *Service) Uninstall(ctx context.Context, userID, key string) error {
	a, err := s.store.GetUserAddon(ctx, userID, key)
	if errors.Is(err, store.ErrNotFound) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if a.Protected {
		return ErrProtected
	}
	return s.store.DeleteUserAddon(ctx, userID, key)
}

// SetEnabled toggles an add-on.
func (s *Service) SetEnabled(ctx context.Context, userID, key string, enabled bool) (*Installed, error) {
	a, err := s.store.GetUserAddon(ctx, userID, key)
	if errors.Is(err, store.ErrNotFound) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if a.Protected && !enabled {
		return nil, ErrProtected
	}
	if err := s.store.SetAddonEnabled(ctx, userID, key, enabled); err != nil {
		return nil, err
	}
	return s.Get(ctx, userID, key)
}

// Reorder changes the collection order (it affects meta and stream priority).
func (s *Service) Reorder(ctx context.Context, userID string, keys []string) ([]Installed, error) {
	if err := s.store.ReorderUserAddons(ctx, userID, keys); err != nil {
		return nil, err
	}
	return s.List(ctx, userID)
}

// Refresh re-downloads the manifest of one add-on.
func (s *Service) Refresh(ctx context.Context, userID, key string) (*Installed, error) {
	a, err := s.store.GetUserAddon(ctx, userID, key)
	if errors.Is(err, store.ErrNotFound) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	m, raw, _, err := s.client.FetchManifest(ctx, a.TransportURL)
	if err != nil {
		return nil, err
	}
	_ = m
	if err := s.store.UpdateAddonManifest(ctx, userID, key, string(raw)); err != nil {
		return nil, err
	}
	return s.Get(ctx, userID, key)
}

// RefreshResult reports the outcome of refreshing one add-on.
type RefreshResult struct {
	Key   string `json:"key"`
	Name  string `json:"name"`
	OK    bool   `json:"ok"`
	Error string `json:"error,omitempty"`
}

// RefreshAll refreshes every add-on of the user concurrently.
func (s *Service) RefreshAll(ctx context.Context, userID string) ([]RefreshResult, error) {
	list, err := s.List(ctx, userID)
	if err != nil {
		return nil, err
	}
	out := make([]RefreshResult, len(list))
	var wg sync.WaitGroup
	for i, a := range list {
		wg.Add(1)
		go func(i int, a Installed) {
			defer wg.Done()
			r := RefreshResult{Key: a.Key, Name: a.Manifest.Name, OK: true}
			if _, err := s.Refresh(ctx, userID, a.Key); err != nil {
				r.OK, r.Error = false, err.Error()
			}
			out[i] = r
		}(i, a)
	}
	wg.Wait()
	return out, nil
}

// DefaultsResult reports which default add-ons were installed.
type DefaultsResult struct {
	Installed []string          `json:"installed"`
	Failed    map[string]string `json:"failed"`
}

// InstallDefaults installs the configured default add-ons (concurrently, but
// keeping the configured order).
func (s *Service) InstallDefaults(ctx context.Context, userID string) DefaultsResult {
	res := DefaultsResult{Installed: []string{}, Failed: map[string]string{}}
	type fetched struct {
		entry RegistryEntry
		raw   []byte
		err   error
	}
	results := make([]fetched, len(s.defaults))
	var wg sync.WaitGroup
	for i, id := range s.defaults {
		e, ok := CuratedByID(id)
		if !ok {
			if strings.Contains(id, "://") {
				e = RegistryEntry{ID: "", Name: id, TransportURL: id}
			} else {
				results[i] = fetched{entry: RegistryEntry{ID: id}, err: fmt.Errorf("unknown registry id")}
				continue
			}
		}
		wg.Add(1)
		go func(i int, e RegistryEntry) {
			defer wg.Done()
			u, err := stremio.NormalizeTransportURL(e.TransportURL)
			if err != nil {
				results[i] = fetched{entry: e, err: err}
				return
			}
			e.TransportURL = u
			_, raw, _, err := s.client.FetchManifest(ctx, u)
			results[i] = fetched{entry: e, raw: raw, err: err}
		}(i, e)
	}
	wg.Wait()
	for i, f := range results {
		name := s.defaults[i]
		if f.err != nil {
			res.Failed[name] = f.err.Error()
			s.log.Warn("default add-on not installed", "addon", name, "err", f.err)
			continue
		}
		ua := &store.UserAddon{UserID: userID, Key: KeyFor(f.entry.TransportURL), TransportURL: f.entry.TransportURL,
			Manifest: string(f.raw), RegistryID: f.entry.ID, Official: f.entry.Official, Protected: f.entry.Protected, Enabled: true}
		if err := s.store.UpsertUserAddon(ctx, ua); err != nil {
			res.Failed[name] = err.Error()
			continue
		}
		res.Installed = append(res.Installed, name)
	}
	return res
}

// Reset removes every add-on and installs the defaults again.
func (s *Service) Reset(ctx context.Context, userID string) (DefaultsResult, error) {
	if err := s.store.DeleteAllUserAddons(ctx, userID); err != nil {
		return DefaultsResult{}, err
	}
	return s.InstallDefaults(ctx, userID), nil
}

// Registry ----------------------------------------------------------------------

// RegistryItem is an add-on listed in the registry with per-user state.
type RegistryItem struct {
	RegistryEntry
	Source       string `json:"source"` // "curated" or a community source URL
	Installed    bool   `json:"installed"`
	System       bool   `json:"system"`           // already active for everyone (system add-on)
	Online       *bool  `json:"online,omitempty"` // result of the latest catalog check, if any
	InstallCount int    `json:"installCount"`
	Key          string `json:"key,omitempty"`
}

// RegistryFilter filters the registry listing.
type RegistryFilter struct {
	Query    string
	Category string
	Type     string
	Resource string
	Source   string // "curated", "community" or "" for both
}

// Registry lists curated and community add-ons merged and ranked.
func (s *Service) Registry(ctx context.Context, userID string, f RegistryFilter) ([]RegistryItem, error) {
	installed := map[string]bool{}
	if userID != "" {
		list, err := s.store.ListUserAddons(ctx, userID)
		if err != nil {
			return nil, err
		}
		for _, a := range list {
			installed[a.TransportURL] = true
		}
	}
	counts, err := s.store.CountAddonInstalls(ctx)
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	items := []RegistryItem{}
	for i, e := range AllEntries() {
		src := "curated"
		if i >= len(Curated) {
			src = "stremio-addons"
		}
		it := RegistryItem{RegistryEntry: e, Source: src, Installed: installed[e.TransportURL], InstallCount: counts[e.TransportURL]}
		if e.TransportURL != "" {
			it.Key = KeyFor(e.TransportURL)
			seen[e.TransportURL] = true
		}
		items = append(items, it)
	}
	community, err := s.store.ListCommunityAddons(ctx)
	if err != nil {
		return nil, err
	}
	sort.SliceStable(community, func(i, j int) bool { return community[i].Rank < community[j].Rank })
	for _, c := range community {
		if seen[c.TransportURL] {
			continue
		}
		seen[c.TransportURL] = true
		var m stremio.Manifest
		if json.Unmarshal([]byte(c.Manifest), &m) != nil {
			continue
		}
		e := RegistryEntry{
			ID: "community:" + KeyFor(c.TransportURL), Name: m.Name, Description: m.Description,
			TransportURL: c.TransportURL, Types: m.Types, Resources: m.ResourceNames(),
			Popularity: 1000 + c.Rank, P2P: m.BehaviorHints.P2P, Configurable: m.BehaviorHints.Configurable,
			ConfigurationRequired: m.BehaviorHints.ConfigurationRequired, Categories: categoriesFor(&m),
		}
		if len(m.Catalogs) > 0 && !contains(e.Resources, "catalog") {
			e.Resources = append(e.Resources, "catalog")
		}
		items = append(items, RegistryItem{RegistryEntry: e, Source: c.Source, Installed: installed[c.TransportURL],
			InstallCount: counts[c.TransportURL], Key: KeyFor(c.TransportURL)})
	}
	system := map[string]bool{}
	if rows, err := s.store.ListSystemAddons(ctx); err == nil {
		for _, r := range rows {
			if r.Enabled {
				system[r.TransportURL] = true
			}
		}
	}
	for i := range items {
		items[i].System = system[items[i].TransportURL]
		if on, known := s.OnlineInLastCheck(items[i].TransportURL); known {
			items[i].Online = &on
		}
	}
	out := items[:0]
	q := strings.ToLower(strings.TrimSpace(f.Query))
	for _, it := range items {
		if q != "" && !strings.Contains(strings.ToLower(it.Name+" "+it.Description+" "+it.ID), q) {
			continue
		}
		if f.Category != "" && !contains(it.Categories, f.Category) {
			continue
		}
		if f.Type != "" && len(it.Types) > 0 && !contains(it.Types, f.Type) { // unknown types are kept
			continue
		}
		if f.Resource != "" && len(it.Resources) > 0 && !contains(it.Resources, f.Resource) {
			continue
		}
		if f.Source == "curated" && it.Source != "curated" || f.Source == "community" && it.Source == "curated" {
			continue
		}
		out = append(out, it)
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Popularity < out[j].Popularity })
	return out, nil
}

func categoriesFor(m *stremio.Manifest) []string {
	cats := []string{}
	if len(m.Catalogs) > 0 {
		cats = append(cats, CatCatalogs)
	}
	if m.HasResource("meta") {
		cats = append(cats, CatMetadata)
	}
	if m.HasResource("stream") {
		cats = append(cats, CatStreams)
	}
	if m.HasResource("subtitles") {
		cats = append(cats, CatSubtitles)
	}
	if m.BehaviorHints.P2P {
		cats = append(cats, CatTorrent)
	}
	if contains(m.Types, "anime") {
		cats = append(cats, CatAnime)
	}
	if contains(m.Types, "tv") {
		cats = append(cats, CatTV)
	}
	return cats
}

// SyncResult reports the outcome of syncing one community source.
type SyncResult struct {
	Source   string    `json:"source"`
	Count    int       `json:"count"`
	Skipped  int       `json:"skipped"`
	Error    string    `json:"error,omitempty"`
	SyncedAt time.Time `json:"syncedAt"`
}

// SyncCommunity downloads Stremio's public add-on collections.
func (s *Service) SyncCommunity(ctx context.Context) []SyncResult {
	s.syncMu.Lock()
	defer s.syncMu.Unlock()
	results := make([]SyncResult, 0, len(s.sources))
	for _, src := range s.sources {
		r := SyncResult{Source: src, SyncedAt: time.Now().UTC()}
		addons, skipped, err := s.fetchCollection(ctx, src)
		if err != nil {
			r.Error = err.Error()
			s.log.Warn("community sync failed", "source", src, "err", err)
		} else {
			r.Count, r.Skipped = len(addons), skipped
			if err := s.store.ReplaceCommunitySource(ctx, src, addons); err != nil {
				r.Error = err.Error()
			}
			s.log.Info("community sync done", "source", src, "addons", len(addons), "skipped", skipped)
		}
		results = append(results, r)
	}
	s.lastSync = results
	return results
}

// LastSync returns the result of the previous sync: an empty list, never nil
// (the admin page reads it as a list), before the first one.
func (s *Service) LastSync() []SyncResult {
	s.syncMu.Lock()
	defer s.syncMu.Unlock()
	return append([]SyncResult{}, s.lastSync...)
}

func (s *Service) fetchCollection(ctx context.Context, src string) ([]store.CommunityAddon, int, error) {
	body, err := s.client.GetURL(ctx, src, stremio.ResourceAddonCatalog)
	if err != nil {
		return nil, 0, err
	}
	var descriptors []stremio.AddonDescriptor
	trimmed := strings.TrimSpace(string(body))
	if strings.HasPrefix(trimmed, "[") {
		err = json.Unmarshal(body, &descriptors)
	} else {
		var resp stremio.AddonCatalogResponse
		err = json.Unmarshal(body, &resp)
		descriptors = resp.Addons
	}
	if err != nil {
		return nil, 0, fmt.Errorf("unrecognized collection format: %w", err)
	}
	out := []store.CommunityAddon{}
	skipped := 0
	seen := map[string]bool{}
	for i, d := range descriptors {
		u, err := stremio.NormalizeTransportURL(d.TransportURL)
		if err != nil || strings.Contains(u, "127.0.0.1") || strings.Contains(u, "localhost") || seen[u] {
			skipped++
			continue
		}
		if _, lint := stremio.LintManifest(d.Manifest); !lint.Valid {
			skipped++
			continue
		}
		seen[u] = true
		out = append(out, store.CommunityAddon{TransportURL: u, Manifest: string(d.Manifest), Source: src, Rank: i + 1})
	}
	return out, skipped, nil
}

func contains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}
