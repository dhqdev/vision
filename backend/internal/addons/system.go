package addons

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/dhqdev/vision/backend/internal/routing"
	"github.com/dhqdev/vision/backend/internal/store"
	"github.com/dhqdev/vision/backend/internal/stremio"
	"github.com/dhqdev/vision/backend/internal/worldtv"
)

// System add-ons are managed by the super admin and active for every user,
// ahead of each user's personal add-ons. Their health (manifest HTTP status,
// latency and a sample stream request) is checked periodically.

// Health states.
const (
	HealthOnline   = "online"   // manifest 200 and valid; stream test OK or not applicable
	HealthDegraded = "degraded" // manifest OK but the sample stream request failed
	HealthOffline  = "offline"  // manifest not 200 / invalid / unreachable
	HealthUnknown  = "unknown"  // never checked
)

// stateSeeded marks that the default system list was installed once, so add-ons
// the super admin removes do not come back on the next boot.
const stateSeeded = "system_addons_seeded"

// Sample titles for the stream test (popular, present in every index).
var (
	sampleMovie  = stremio.ResourcePath{Resource: "stream", Type: "movie", ID: "tt0111161"}      // Um Sonho de Liberdade
	sampleSeries = stremio.ResourcePath{Resource: "stream", Type: "series", ID: "tt0903747:1:1"} // Breaking Bad S01E01
)

// ErrManifestUnavailable is returned when an add-on's manifest cannot be
// fetched while adding or re-configuring it.
var ErrManifestUnavailable = errors.New("could not fetch the add-on manifest")

// Health is the latest health check of a system add-on.
type Health struct {
	State           string     `json:"state"`
	CheckedAt       *time.Time `json:"checkedAt,omitempty"`
	Status          int        `json:"status"`
	LatencyMs       int64      `json:"latencyMs"`
	Error           string     `json:"error,omitempty"`
	StreamTested    bool       `json:"streamTested"`
	StreamStatus    int        `json:"streamStatus"`
	StreamCount     int        `json:"streamCount"`
	StreamLatencyMs int64      `json:"streamLatencyMs"`
	LastOKAt        *time.Time `json:"lastOkAt,omitempty"`
	ChecksTotal     int        `json:"checksTotal"`
	ChecksOK        int        `json:"checksOk"`
	Uptime          float64    `json:"uptime"` // percent of successful checks; -1 when never checked
}

// SystemAddon is the super admin's view of a system add-on.
type SystemAddon struct {
	Key          string            `json:"key"`
	TransportURL string            `json:"transportUrl"`
	ConfigureURL string            `json:"configureUrl,omitempty"`
	RegistryID   string            `json:"registryId,omitempty"`
	Note         string            `json:"note"`
	Name         string            `json:"name"`
	Version      string            `json:"version,omitempty"`
	Description  string            `json:"description,omitempty"`
	Logo         string            `json:"logo,omitempty"`
	Types        []string          `json:"types"`
	Resources    []string          `json:"resources"`
	Manifest     *stremio.Manifest `json:"manifest,omitempty"`
	Protected    bool              `json:"protected"`
	Enabled      bool              `json:"enabled"`
	Position     int               `json:"position"`
	Section      string            `json:"section"` // forced app section ("" = automatic)
	AddedAt      time.Time         `json:"addedAt"`
	UpdatedAt    time.Time         `json:"updatedAt"`
	Health       Health            `json:"health"`
}

// PublicSystemAddon is what regular users see: no transport URL (it may carry
// debrid keys) and no error details.
type PublicSystemAddon struct {
	Key         string   `json:"key"`
	Name        string   `json:"name"`
	Version     string   `json:"version,omitempty"`
	Description string   `json:"description,omitempty"`
	Logo        string   `json:"logo,omitempty"`
	Types       []string `json:"types"`
	Resources   []string `json:"resources"`
	Online      bool     `json:"online"`
}

// SystemPatch changes a system add-on; nil fields are kept.
type SystemPatch struct {
	Enabled      *bool   `json:"enabled"`
	Note         *string `json:"note"`
	TransportURL *string `json:"transportUrl"`
	// Section forces the app section (movie, series, anime, tv, other);
	// "" goes back to automatic. The HTTP layer validates the value.
	Section *string `json:"section"`
}

func healthOf(a store.SystemAddon) Health {
	h := Health{
		CheckedAt: a.CheckAt, Status: a.CheckStatus, LatencyMs: a.CheckLatencyMs, Error: a.CheckError,
		StreamTested: a.StreamCount >= 0 || a.StreamStatus != 0, StreamStatus: a.StreamStatus, StreamCount: a.StreamCount,
		StreamLatencyMs: a.StreamLatencyMs, LastOKAt: a.LastOKAt, ChecksTotal: a.ChecksTotal, ChecksOK: a.ChecksOK, Uptime: -1,
	}
	if a.ChecksTotal > 0 {
		h.Uptime = float64(a.ChecksOK) * 100 / float64(a.ChecksTotal)
	}
	switch {
	case a.CheckAt == nil:
		h.State = HealthUnknown
	case a.CheckStatus != 200 || a.CheckError != "":
		h.State = HealthOffline
	case h.StreamTested && a.StreamStatus != 200:
		h.State = HealthDegraded
	default:
		h.State = HealthOnline
	}
	return h
}

func parseStoredManifest(raw string) *stremio.Manifest {
	if raw == "" {
		return nil
	}
	var m stremio.Manifest
	if json.Unmarshal([]byte(raw), &m) != nil {
		return nil
	}
	return &m
}

func toSystemAddon(a store.SystemAddon) SystemAddon {
	out := SystemAddon{
		Key: a.Key, TransportURL: a.TransportURL, RegistryID: a.RegistryID, Note: a.Note,
		Enabled: a.Enabled, Position: a.Position, Section: a.Section, AddedAt: a.AddedAt, UpdatedAt: a.UpdatedAt,
		Types: []string{}, Resources: []string{}, Health: healthOf(a),
	}
	e, curated := CuratedByID(a.RegistryID)
	if curated {
		out.Name, out.Description, out.Protected = e.Name, e.Description, e.Protected
		out.Types, out.Resources = e.Types, e.Resources
	}
	if m := parseStoredManifest(a.Manifest); m != nil {
		out.Manifest = m
		out.Name, out.Version, out.Description, out.Logo = m.Name, m.Version, m.Description, m.Logo
		out.Types, out.Resources = m.Types, m.ResourceNames()
		if m.BehaviorHints.Configurable || m.BehaviorHints.ConfigurationRequired {
			out.ConfigureURL = stremio.ConfigureURL(a.TransportURL)
		}
	} else if curated && e.Configurable {
		out.ConfigureURL = stremio.ConfigureURL(a.TransportURL)
	}
	if out.Name == "" {
		out.Name = stremio.RedactURL(a.TransportURL)
	}
	if out.Types == nil {
		out.Types = []string{}
	}
	if out.Resources == nil {
		out.Resources = []string{}
	}
	return out
}

// ListSystem returns every system add-on with its health, in order.
func (s *Service) ListSystem(ctx context.Context) ([]SystemAddon, error) {
	rows, err := s.store.ListSystemAddons(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]SystemAddon, 0, len(rows))
	for _, r := range rows {
		out = append(out, toSystemAddon(r))
	}
	return out, nil
}

// GetSystem returns one system add-on.
func (s *Service) GetSystem(ctx context.Context, key string) (*SystemAddon, error) {
	a, err := s.store.GetSystemAddon(ctx, key)
	if errors.Is(err, store.ErrNotFound) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	out := toSystemAddon(*a)
	return &out, nil
}

// PublicSystem lists the enabled system add-ons for regular users.
func (s *Service) PublicSystem(ctx context.Context) ([]PublicSystemAddon, error) {
	all, err := s.ListSystem(ctx)
	if err != nil {
		return nil, err
	}
	out := []PublicSystemAddon{}
	for _, a := range all {
		if !a.Enabled || a.Manifest == nil {
			continue
		}
		out = append(out, PublicSystemAddon{
			Key: a.Key, Name: a.Name, Version: a.Version, Description: a.Description, Logo: a.Logo,
			Types: a.Types, Resources: a.Resources,
			Online: a.Health.State == HealthOnline || a.Health.State == HealthDegraded || a.Health.State == HealthUnknown,
		})
	}
	return out, nil
}

// SystemEnabled returns the enabled system add-ons (what every user gets).
func (s *Service) SystemEnabled(ctx context.Context) ([]Installed, error) {
	return s.systemInstalled(ctx)
}

// systemInstalled returns the enabled system add-ons that have a valid
// manifest, converted to the collection format used by the aggregator.
func (s *Service) systemInstalled(ctx context.Context) ([]Installed, error) {
	rows, err := s.store.ListSystemAddons(ctx)
	if err != nil {
		return nil, err
	}
	out := []Installed{}
	for _, r := range rows {
		if !r.Enabled {
			continue
		}
		m := parseStoredManifest(r.Manifest)
		if m == nil {
			continue
		}
		e, _ := CuratedByID(r.RegistryID)
		out = append(out, Installed{
			Key: r.Key, TransportURL: r.TransportURL, Manifest: m, RegistryID: r.RegistryID,
			Official: e.Official, Protected: true, Enabled: true, Position: r.Position, System: true, Section: r.Section,
			InstalledAt: r.AddedAt, UpdatedAt: r.UpdatedAt,
		})
	}
	return out, nil
}

// resolveSource turns a registry id or URL into a normalized transport URL.
func resolveSource(rawURL, registryID string) (string, string, error) {
	if registryID != "" {
		e, ok := CuratedByID(registryID)
		if !ok {
			return "", "", fmt.Errorf("%w: %q", ErrUnknownRegistry, registryID)
		}
		if e.TransportURL == "" {
			return "", "", fmt.Errorf("%s: %w", e.Name, ErrNoPublicInstance)
		}
		rawURL = e.TransportURL
	}
	u, err := stremio.NormalizeTransportURL(rawURL)
	if err != nil {
		return "", "", err
	}
	if registryID == "" {
		if e, ok := CuratedByURL(u); ok {
			registryID = e.ID
		}
	}
	return u, registryID, nil
}

// fetchManifestRaw fetches and validates a manifest, returning it compacted.
func (s *Service) fetchManifestRaw(ctx context.Context, u string) (string, error) {
	m, raw, _, err := s.client.FetchManifest(ctx, u)
	if err != nil {
		return "", err
	}
	compact, err := json.Marshal(json.RawMessage(raw))
	if err != nil {
		compact, _ = json.Marshal(m)
	}
	return string(compact), nil
}

// AddSystem adds an add-on (by URL or registry id) to the system list and
// checks its health. With requireManifest the add-on is only added when its
// manifest can be fetched now.
func (s *Service) AddSystem(ctx context.Context, rawURL, registryID, note string, requireManifest bool) (*SystemAddon, error) {
	u, regID, err := resolveSource(rawURL, registryID)
	if err != nil {
		return nil, err
	}
	manifest, ferr := s.fetchManifestRaw(ctx, u)
	if ferr != nil && requireManifest {
		return nil, fmt.Errorf("%w: %w", ErrManifestUnavailable, ferr)
	}
	a := &store.SystemAddon{Key: KeyFor(u), TransportURL: u, Manifest: manifest, RegistryID: regID, Note: note, Enabled: true}
	if err := s.store.InsertSystemAddon(ctx, a); err != nil {
		return nil, err
	}
	s.log.Info("system add-on added", "url", stremio.RedactURL(u), "manifest", ferr == nil)
	return s.CheckSystem(ctx, a.Key)
}

// UpdateSystem enables/disables, annotates or re-configures (new URL) a system add-on.
func (s *Service) UpdateSystem(ctx context.Context, key string, p SystemPatch) (*SystemAddon, error) {
	cur, err := s.store.GetSystemAddon(ctx, key)
	if errors.Is(err, store.ErrNotFound) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if p.TransportURL != nil && strings.TrimSpace(*p.TransportURL) != "" {
		u, regID, err := resolveSource(*p.TransportURL, "")
		if err != nil {
			return nil, err
		}
		if regID == "" {
			regID = cur.RegistryID // a configured URL of the same add-on keeps its registry id
		}
		if u != cur.TransportURL {
			manifest, err := s.fetchManifestRaw(ctx, u)
			if err != nil {
				return nil, fmt.Errorf("%w: %w", ErrManifestUnavailable, err)
			}
			newKey := KeyFor(u)
			if err := s.store.UpdateSystemAddonURL(ctx, key, newKey, u, manifest, regID); err != nil {
				return nil, err
			}
			s.log.Info("system add-on re-configured", "url", stremio.RedactURL(u))
			if s.router != nil {
				s.router.Forget(key) // new configuration: measured from scratch
			}
			key = newKey
			cur, err = s.store.GetSystemAddon(ctx, key)
			if err != nil {
				return nil, err
			}
		}
	}
	enabled, note := cur.Enabled, cur.Note
	if p.Enabled != nil {
		if !*p.Enabled && isProtectedSystem(*cur) {
			return nil, ErrProtected
		}
		enabled = *p.Enabled
	}
	if p.Note != nil {
		note = strings.TrimSpace(*p.Note)
	}
	if err := s.store.UpdateSystemAddon(ctx, key, enabled, note); err != nil {
		return nil, err
	}
	if p.Section != nil && *p.Section != cur.Section {
		if err := s.store.SetSystemAddonSection(ctx, key, *p.Section); err != nil {
			return nil, err
		}
	}
	if p.TransportURL != nil {
		return s.CheckSystem(ctx, key)
	}
	return s.GetSystem(ctx, key)
}

func isProtectedSystem(a store.SystemAddon) bool {
	e, ok := CuratedByID(a.RegistryID)
	return ok && e.Protected
}

// RemoveSystem deletes a system add-on (Cinemeta is protected).
func (s *Service) RemoveSystem(ctx context.Context, key string) error {
	cur, err := s.store.GetSystemAddon(ctx, key)
	if errors.Is(err, store.ErrNotFound) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if isProtectedSystem(*cur) {
		return ErrProtected
	}
	if err := s.store.DeleteSystemAddon(ctx, key); err != nil {
		return err
	}
	if s.router != nil {
		s.router.Forget(key)
	}
	return nil
}

// ReorderSystem sets the order of the system add-ons (the first one with
// "meta" answers details pages, so Cinemeta usually stays on top).
func (s *Service) ReorderSystem(ctx context.Context, keys []string) ([]SystemAddon, error) {
	if err := s.store.ReorderSystemAddons(ctx, keys); err != nil {
		return nil, err
	}
	return s.ListSystem(ctx)
}

// CheckSystem runs a health check now and returns the updated add-on.
func (s *Service) CheckSystem(ctx context.Context, key string) (*SystemAddon, error) {
	a, err := s.store.GetSystemAddon(ctx, key)
	if errors.Is(err, store.ErrNotFound) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	res := s.runCheck(ctx, *a)
	if err := s.store.RecordSystemAddonCheck(ctx, key, res); err != nil {
		return nil, err
	}
	return s.GetSystem(ctx, key)
}

// CheckAllSystem checks every system add-on in parallel.
func (s *Service) CheckAllSystem(ctx context.Context) ([]SystemAddon, error) {
	s.checkMu.Lock()
	defer s.checkMu.Unlock()
	rows, err := s.store.ListSystemAddons(ctx)
	if err != nil {
		return nil, err
	}
	var wg sync.WaitGroup
	sem := make(chan struct{}, 6)
	for _, r := range rows {
		wg.Add(1)
		go func(r store.SystemAddon) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			res := s.runCheck(ctx, r)
			if err := s.store.RecordSystemAddonCheck(ctx, r.Key, res); err != nil && !errors.Is(err, store.ErrNotFound) {
				s.log.Warn("record add-on check", "err", err)
			}
		}(r)
	}
	wg.Wait()
	return s.ListSystem(ctx)
}

// runCheck fetches the manifest (HTTP status + latency) and, for stream
// add-ons, a sample stream response for every kind of content they offer
// (feeding the automatic ranking).
func (s *Service) runCheck(ctx context.Context, a store.SystemAddon) store.SystemAddonCheck {
	transportURL := a.TransportURL
	c := store.SystemAddonCheck{At: time.Now(), StreamCount: -1}
	p := s.client.Probe(ctx, transportURL)
	c.Status, c.LatencyMs, c.Error = p.Status, p.LatencyMs, p.Error
	if p.Status != 200 || p.Error != "" {
		if c.Error == "" {
			c.Error = fmt.Sprintf("HTTP %d", p.Status)
		}
		s.observeDown(a, nil, p)
		return c
	}
	m, lint := stremio.LintManifest(p.Body)
	if !lint.Valid {
		c.Error = "manifest inválido: " + strings.Join(lint.Errors, "; ")
		s.observeDown(a, m, p)
		return c
	}
	c.OK = true
	if compact, err := json.Marshal(json.RawMessage(p.Body)); err == nil {
		c.Manifest = string(compact)
	}
	ref := routing.Ref{Key: a.Key, Name: m.Name, Logo: m.Logo}
	samples := s.streamSamples(ctx, transportURL, m)
	type probe struct {
		sp      stremio.ProbeResult
		count   int
		quality float64
	}
	probes := make([]probe, len(samples))
	var wg sync.WaitGroup
	for i, sample := range samples { // every kind in parallel
		wg.Add(1)
		go func() {
			defer wg.Done()
			sp, count, quality := s.probeStreams(ctx, transportURL, sample)
			probes[i] = probe{sp, count, quality}
		}()
	}
	wg.Wait()
	first := true
	for i, sample := range samples {
		sp, count, quality := probes[i].sp, probes[i].count, probes[i].quality
		if first { // the main stream test shown in the panel
			c.StreamStatus, c.StreamLatencyMs = sp.Status, sp.LatencyMs
			if sp.Status == 200 && count >= 0 {
				c.StreamCount = count
			} else if sp.Status == 200 {
				c.StreamStatus = 0
			}
			first = false
		}
		s.router.Observe(ref, sample.Type, routing.Outcome{
			Source: routing.SourceCheck, Duration: time.Duration(sp.LatencyMs) * time.Millisecond,
			Err: sp.Status != 200 || count < 0, Count: max(count, 0), Quality: quality,
		})
	}
	return c
}

// observeDown records an unreachable add-on in every kind it is ranked for.
func (s *Service) observeDown(a store.SystemAddon, m *stremio.Manifest, p stremio.ProbeResult) {
	if s.router == nil {
		return
	}
	if m == nil {
		m = parseStoredManifest(a.Manifest)
	}
	if m == nil {
		return
	}
	ref := routing.Ref{Key: a.Key, Name: m.Name, Logo: m.Logo}
	for _, t := range m.Types {
		if m.IsResourceSupported(stremio.ResourcePath{Resource: stremio.ResourceStream, Type: t, ID: "tt0111161"}) || hasStreamResource(m, t) {
			s.router.Observe(ref, t, routing.Outcome{Source: routing.SourceCheck, Duration: time.Duration(p.LatencyMs) * time.Millisecond, Err: true})
		}
	}
}

func hasStreamResource(m *stremio.Manifest, typ string) bool {
	for _, r := range m.ResourceNames() {
		if r == stremio.ResourceStream {
			return slices.Contains(m.Types, typ)
		}
	}
	return false
}

// streamSamples picks, for each kind the add-on streams, a title to test:
// well-known IMDb titles for movies and series, otherwise the first item of
// the add-on's own catalog of that kind (live TV, music...).
func (s *Service) streamSamples(ctx context.Context, transportURL string, m *stremio.Manifest) []stremio.ResourcePath {
	var out []stremio.ResourcePath
	seen := map[string]bool{}
	for _, t := range m.Types {
		if seen[t] || len(out) >= 5 {
			continue
		}
		seen[t] = true
		switch t {
		case "movie":
			if m.IsResourceSupported(sampleMovie) {
				out = append(out, sampleMovie)
				continue
			}
		case "series":
			if m.IsResourceSupported(sampleSeries) {
				out = append(out, sampleSeries)
				continue
			}
		}
		if t == "series" || t == "anime" || t == "channel" || !hasStreamResource(m, t) {
			continue // need an episode/video id: not testable from a catalog item alone
		}
		if id := s.firstCatalogItem(ctx, transportURL, m, t); id != "" {
			sp := stremio.ResourcePath{Resource: stremio.ResourceStream, Type: t, ID: id}
			if m.IsResourceSupported(sp) {
				out = append(out, sp)
			}
		}
	}
	return out
}

func (s *Service) firstCatalogItem(ctx context.Context, transportURL string, m *stremio.Manifest, typ string) string {
	for _, cat := range m.Catalogs {
		if cat.Type != typ {
			continue
		}
		required := false
		for _, e := range cat.Extra {
			required = required || e.IsRequired
		}
		if required {
			continue
		}
		var r stremio.CatalogResponse
		cctx, cancel := context.WithTimeout(ctx, 20*time.Second)
		err := s.client.Get(cctx, transportURL, stremio.ResourcePath{Resource: stremio.ResourceCatalog, Type: typ, ID: cat.ID}, &r)
		cancel()
		if err != nil {
			continue
		}
		for _, mp := range r.Metas {
			if mp.ID != "" {
				return mp.ID
			}
		}
	}
	return ""
}

// probeStreams requests a sample stream list: count is -1 when the answer is
// not a valid stream list.
func (s *Service) probeStreams(ctx context.Context, transportURL string, sample stremio.ResourcePath) (stremio.ProbeResult, int, float64) {
	u, err := stremio.BuildURL(transportURL, sample)
	if err != nil {
		return stremio.ProbeResult{Error: err.Error()}, -1, -1
	}
	sp := s.client.Probe(ctx, u)
	if sp.Status != 200 {
		return sp, -1, -1
	}
	var body stremio.StreamsResponse
	if json.Unmarshal(sp.Body, &body) != nil {
		return sp, -1, -1
	}
	q := -1.0
	for _, st := range body.Streams {
		q = max(q, routing.QualityOf(st.Name, st.Title, st.Description))
	}
	return sp, len(body.Streams), q
}

// SeedSystem installs the default system add-ons once (first boot). entries
// are registry ids or manifest URLs. Add-ons that are offline at that moment
// are still added; their manifest is fetched by the next health check.
func (s *Service) SeedSystem(ctx context.Context, entries []string) {
	if _, err := s.store.GetState(ctx, stateSeeded); err == nil {
		return
	}
	added := 0
	for _, e := range entries {
		e = strings.TrimSpace(e)
		if e == "" {
			continue
		}
		var rawURL, regID string
		if strings.Contains(e, "://") {
			rawURL = e
		} else {
			regID = e
		}
		u, id, err := resolveSource(rawURL, regID)
		if err != nil {
			s.log.Warn("default system add-on skipped", "entry", stremio.RedactURL(e), "err", err)
			continue
		}
		manifest, ferr := s.fetchManifestRaw(ctx, u)
		a := &store.SystemAddon{Key: KeyFor(u), TransportURL: u, Manifest: manifest, RegistryID: id, Enabled: true}
		if err := s.store.InsertSystemAddon(ctx, a); err != nil && !errors.Is(err, store.ErrConflict) {
			s.log.Warn("default system add-on", "url", stremio.RedactURL(u), "err", err)
			continue
		}
		if ferr != nil {
			s.log.Warn("default system add-on added without manifest (will retry)", "url", stremio.RedactURL(u), "err", ferr)
		}
		added++
	}
	now := time.Now().UTC().Format(time.RFC3339)
	if err := s.store.SetState(ctx, stateSeeded, now); err != nil {
		s.log.Warn("mark system add-ons seeded", "err", err)
	}
	_ = s.store.SetState(ctx, stateSeededV2, now) // a fresh install already has the whole list
	_ = s.store.SetState(ctx, stateRetiredV3, now)
	_ = s.store.SetState(ctx, stateNoRadioV4, now)
	_ = s.store.SetState(ctx, stateFenixV5, now)
	_ = s.store.SetState(ctx, stateWorldTVV6, now)
	s.log.Info("default system add-ons installed", "count", added)
}

// stateSeededV2 marks the second wave of default system add-ons (live TV,
// anime and more stream sources) as applied on an existing install.
const stateSeededV2 = "system_addons_seeded_v2"

// seededInV2 are the defaults added in the second wave: installs that were
// seeded before get them once (the ones the super admin removes later do not
// come back).
var seededInV2 = map[string]bool{
	"streaming-catalogs": true, "anime-kitsu": true, "anime-catalogs": true, "comet": true, "peerflix": true,
	"torrentsdb": true, "pluto-tv": true, "tvvio": true, "tvplay": true, "guirepo-tv": true, "ntc-tv": true,
	"iptv-org": true, "stremtv-us": true, "all-iptv": true, "nuvio-live-sports": true, "iracemaflix": true,
}

// stateNoRadioV4 marks the one-time removal of the radio add-ons: Vision no
// longer offers radio (the section left the app in 2026-12).
const stateNoRadioV4 = "system_addons_no_radio_v4"

// radioAddons are the radio defaults that earlier versions installed.
var radioAddons = map[string]bool{"radios": true, "badradio": true, "radio-br": true}

// removeRadio uninstalls, once, the radio add-ons of the system list.
func (s *Service) removeRadio(ctx context.Context, rows []store.SystemAddon) {
	if _, err := s.store.GetState(ctx, stateNoRadioV4); err == nil {
		return
	}
	n := 0
	for _, r := range rows {
		if !radioAddons[r.RegistryID] {
			continue
		}
		if err := s.store.DeleteSystemAddon(ctx, r.Key); err == nil {
			n++
		}
	}
	if err := s.store.SetState(ctx, stateNoRadioV4, time.Now().UTC().Format(time.RFC3339)); err != nil {
		s.log.Warn("mark radio add-ons removed", "err", err)
	}
	if n > 0 {
		s.log.Info("radio add-ons removed (Vision no longer offers radio)", "count", n)
	}
}

// movedURLs are add-ons that changed address: the system entry follows.
var movedURLs = map[string]string{
	"https://froststream.cloutteam.com/manifest.json":   "https://froststream.cc/manifest.json",
	"https://fenixflix-ur9u.onrender.com/manifest.json": "https://fenixflix.fenixhub.online/manifest.json",
	// without configuration it no longer has catalogs
	"https://1fe84bc728af-stremio-anime-catalogs.baby-beamup.club/manifest.json": animeCatalogsURL,
}

// retiredNote starts the note of the add-ons switched off by an update.
const retiredNote = "Desativado na atualização: "

// stateRetiredV3 marks the one-time switch-off of the first-wave defaults that
// the end-to-end tests found broken without a personal configuration.
const stateRetiredV3 = "system_addons_retired_v3"

// retiredInV3: tested in 2026-12 — catalogs failing (TMDB Alternatives HTTP 500,
// FrostStream 403 "not authenticated"), 0 streams without configuration
// (MediaFusion, CineTorrent). They stay installed,
// switched off with a note: the super admin turns them back on after
// configuring them.
var retiredInV3 = map[string]string{
	"tmdb-alternatives": "catálogos respondendo HTTP 500",
	"froststream":       "precisa de login/configuração (catálogo 403, nenhum stream tocável)",
	"mediafusion":       "sem streams sem a configuração pessoal (debrid)",
	"cinetorrent":       "nenhum stream nos testes",
}

func (s *Service) retireBroken(ctx context.Context, rows []store.SystemAddon) {
	if _, err := s.store.GetState(ctx, stateRetiredV3); err == nil {
		return
	}
	n := 0
	for _, r := range rows {
		why, ok := retiredInV3[r.RegistryID]
		if !ok || !r.Enabled {
			continue
		}
		note := retiredNote + why + ". Ative de novo depois de configurar."
		if err := s.store.UpdateSystemAddon(ctx, r.Key, false, note); err == nil {
			n++
		}
	}
	if err := s.store.SetState(ctx, stateRetiredV3, time.Now().UTC().Format(time.RFC3339)); err != nil {
		s.log.Warn("mark system add-ons v3 retired", "err", err)
	}
	if n > 0 {
		s.log.Info("broken default add-ons switched off (they need configuration or are offline)", "count", n)
	}
}

// stateFenixV5 marks FenixFlix as turned on, once, in an existing install.
const stateFenixV5 = "system_addons_fenix_v5"

// movedNote is what 0.23.1 wrote on FenixFlix when it followed the new address.
const movedNote = "Mudou de endereço."

// turnOnFenix turns on FenixFlix (dubbed movies, series and anime over plain
// HTTP) in the installs that had it off, or did not have it, while its old
// address was down. Only once: the super admin can switch it off afterwards.
func (s *Service) turnOnFenix(ctx context.Context, rows []store.SystemAddon, entries []string) {
	const id = "fenixflix"
	if _, err := s.store.GetState(ctx, stateFenixV5); err == nil {
		return
	}
	var cur *store.SystemAddon
	for i, r := range rows {
		if r.RegistryID != id {
			continue
		}
		cur = &rows[i]
		if _, old := movedURLs[r.TransportURL]; !old {
			break
		}
	}
	switch {
	case cur == nil:
		if !slices.Contains(entries, id) {
			break // the stack chose its own list
		}
		if err := s.addDefault(ctx, id); err != nil {
			s.log.Warn("FenixFlix not installed (will retry next boot)", "err", err)
			return
		}
		s.log.Info("FenixFlix installed")
	case movedURLs[cur.TransportURL] != "":
		return // still at the old address (the new one did not answer): next boot
	case !cur.Enabled:
		note := cur.Note
		if strings.HasPrefix(note, retiredNote) || strings.HasPrefix(note, movedNote) {
			note = ""
		}
		if err := s.store.UpdateSystemAddon(ctx, cur.Key, true, note); err != nil {
			s.log.Warn("FenixFlix not turned on (will retry next boot)", "err", err)
			return
		}
		s.log.Info("FenixFlix turned on")
	}
	if err := s.store.SetState(ctx, stateFenixV5, time.Now().UTC().Format(time.RFC3339)); err != nil {
		s.log.Warn("mark FenixFlix turned on", "err", err)
	}
}

// stateWorldTVV6 marks Vision's own list of channels by country as added,
// once, to an existing install.
const stateWorldTVV6 = "system_addons_world_tv_v6"

// addWorldTV installs the channels by country, unless the stack chose its own
// list of add-ons without them. Removed or switched off by the super admin
// later, they do not come back.
func (s *Service) addWorldTV(ctx context.Context, entries []string) {
	if _, err := s.store.GetState(ctx, stateWorldTVV6); err == nil || !slices.Contains(entries, worldtv.AddonID) {
		return
	}
	if err := s.addDefault(ctx, worldtv.AddonID); err != nil {
		s.log.Warn("channels by country not added (will retry next boot)", "err", err)
		return
	}
	if err := s.store.SetState(ctx, stateWorldTVV6, time.Now().UTC().Format(time.RFC3339)); err != nil {
		s.log.Warn("mark channels by country added", "err", err)
	}
	s.log.Info("channels by country added to the system add-ons")
}

// addDefault installs an add-on of the catalog as a system one. Offline right
// now, it is added anyway: the next health check fetches its manifest.
func (s *Service) addDefault(ctx context.Context, registryID string) error {
	u, id, err := resolveSource("", registryID)
	if err != nil {
		return err
	}
	manifest, ferr := s.fetchManifestRaw(ctx, u)
	a := &store.SystemAddon{Key: KeyFor(u), TransportURL: u, Manifest: manifest, RegistryID: id, Enabled: true}
	if err := s.store.InsertSystemAddon(ctx, a); err != nil && !errors.Is(err, store.ErrConflict) {
		return err
	}
	if ferr != nil {
		s.log.Warn("new default system add-on added without manifest (will retry)", "url", stremio.RedactURL(u), "err", ferr)
	}
	return nil
}

// UpgradeSystem applies, once, the second wave of default add-ons to an
// install seeded before it, and follows add-ons that moved.
func (s *Service) UpgradeSystem(ctx context.Context, entries []string) {
	rows, err := s.store.ListSystemAddons(ctx)
	if err != nil {
		return
	}
	for _, r := range rows {
		if to, ok := movedURLs[r.TransportURL]; ok {
			if _, err := s.UpdateSystem(ctx, r.Key, SystemPatch{TransportURL: &to}); err != nil {
				s.log.Warn("moved add-on not updated (will retry next boot)", "from", stremio.RedactURL(r.TransportURL), "err", err)
			} else {
				s.log.Info("system add-on moved to its new address", "to", stremio.RedactURL(to))
			}
		}
	}
	if fresh, err := s.store.ListSystemAddons(ctx); err == nil {
		rows = fresh // a moved add-on has a new key
	}
	s.retireBroken(ctx, rows)
	s.removeRadio(ctx, rows)
	s.turnOnFenix(ctx, rows, entries)
	s.addWorldTV(ctx, entries)
	if _, err := s.store.GetState(ctx, stateSeededV2); err == nil {
		return
	}
	have := map[string]bool{}
	for _, r := range rows {
		have[r.RegistryID], have[r.TransportURL] = true, true
	}
	added := 0
	for _, e := range entries {
		e = strings.TrimSpace(e)
		if !seededInV2[e] || have[e] {
			continue
		}
		u, id, err := resolveSource("", e)
		if err != nil || have[u] {
			continue
		}
		if err := s.addDefault(ctx, id); err != nil {
			s.log.Warn("new default system add-on", "url", stremio.RedactURL(u), "err", err)
			continue
		}
		added++
	}
	if err := s.store.SetState(ctx, stateSeededV2, time.Now().UTC().Format(time.RFC3339)); err != nil {
		s.log.Warn("mark system add-ons v2 seeded", "err", err)
	}
	if added > 0 {
		s.log.Info("new default system add-ons installed (live TV, anime, more sources)", "count", added)
	}
}

// RunHealthChecks checks every system add-on now and then every interval,
// until ctx is cancelled.
func (s *Service) RunHealthChecks(ctx context.Context, interval time.Duration) {
	if interval <= 0 {
		return
	}
	t := time.NewTimer(5 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			if list, err := s.CheckAllSystem(ctx); err == nil {
				down := 0
				for _, a := range list {
					if a.Enabled && a.Health.State == HealthOffline {
						down++
					}
				}
				s.log.Info("add-on health check", "total", len(list), "offline", down)
			}
			t.Reset(interval)
		}
	}
}

// RegistryHealth is the status of one catalog add-on's public instance.
type RegistryHealth struct {
	ID                    string   `json:"id"`
	Name                  string   `json:"name"`
	TransportURL          string   `json:"transportUrl,omitempty"`
	Homepage              string   `json:"homepage,omitempty"`
	Categories            []string `json:"categories"`
	Source                string   `json:"source"` // curated | stremio-addons
	Status                int      `json:"status"`
	LatencyMs             int64    `json:"latencyMs"`
	Error                 string   `json:"error,omitempty"`
	Version               string   `json:"version,omitempty"`
	Types                 []string `json:"types"`
	Resources             []string `json:"resources"`
	Online                bool     `json:"online"`
	InSystem              bool     `json:"inSystem"`
	Configurable          bool     `json:"configurable"`
	ConfigurationRequired bool     `json:"configurationRequired"`
	SelfHosted            bool     `json:"selfHosted"`
	// Site: the real status check of stremio-addons.net (manifest reachable,
	// N catalog items, N playable streams), when the add-on is listed there.
	Site  *SiteStatus `json:"site,omitempty"`
	Stars int         `json:"stars,omitempty"`
}

// RegistryCheck is a pass over the whole catalog (curated + community list).
type RegistryCheck struct {
	Running    bool              `json:"running"`
	StartedAt  *time.Time        `json:"startedAt,omitempty"`
	CheckedAt  *time.Time        `json:"checkedAt,omitempty"`
	Done       int               `json:"done"`
	Total      int               `json:"total"`
	Online     int               `json:"online"`
	ByCategory map[string][2]int `json:"byCategory"` // category → [online, total]
	Items      []RegistryHealth  `json:"items"`
}

// StartRegistryCheck probes, in the background, the manifest of every catalog
// add-on (the "who is up" view of the super admin panel). It returns false if
// a check is already running. Progress and results come from RegistryStatus.
func (s *Service) StartRegistryCheck() bool {
	s.regMu.Lock()
	if s.regCheck != nil && s.regCheck.Running {
		s.regMu.Unlock()
		return false
	}
	entries := AllEntries()
	now := time.Now().UTC()
	items := make([]RegistryHealth, len(entries))
	for i, e := range entries {
		src := "curated"
		if i >= len(Curated) {
			src = "stremio-addons"
		}
		items[i] = RegistryHealth{
			ID: e.ID, Name: e.Name, TransportURL: e.TransportURL, Homepage: e.Homepage, Categories: e.Categories, Source: src,
			Types: e.Types, Resources: e.Resources, Configurable: e.Configurable,
			ConfigurationRequired: e.ConfigurationRequired, SelfHosted: e.SelfHosted, Site: e.SiteStatus, Stars: e.Stars,
		}
	}
	s.regCheck = &RegistryCheck{Running: true, StartedAt: &now, Total: len(items), Items: items, ByCategory: map[string][2]int{}}
	s.regMu.Unlock()

	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
		defer cancel()
		inSystem := map[string]bool{}
		if rows, err := s.store.ListSystemAddons(ctx); err == nil {
			for _, r := range rows {
				inSystem[r.TransportURL] = true
			}
		}
		var wg sync.WaitGroup
		sem := make(chan struct{}, 16)
		for i := range items {
			wg.Add(1)
			go func(i int) {
				defer wg.Done()
				sem <- struct{}{}
				defer func() { <-sem }()
				h := s.probeEntry(ctx, items[i])
				h.InSystem = inSystem[h.TransportURL]
				s.regMu.Lock()
				s.regCheck.Items[i] = h
				s.regCheck.Done++
				s.regMu.Unlock()
			}(i)
		}
		wg.Wait()
		s.regMu.Lock()
		defer s.regMu.Unlock()
		end := time.Now().UTC()
		rc := s.regCheck
		rc.Running, rc.CheckedAt, rc.Online = false, &end, 0
		for _, it := range rc.Items {
			if it.Online {
				rc.Online++
			}
			for _, c := range it.Categories {
				v := rc.ByCategory[c]
				v[1]++
				if it.Online {
					v[0]++
				}
				rc.ByCategory[c] = v
			}
		}
		s.log.Info("catalog check finished", "online", rc.Online, "total", rc.Total)
	}()
	return true
}

func (s *Service) probeEntry(ctx context.Context, h RegistryHealth) RegistryHealth {
	if h.TransportURL == "" {
		return h // nothing to probe: self-hosted, or the manifest URL is on the add-on's page
	}
	p := s.client.Probe(ctx, h.TransportURL)
	h.Status, h.LatencyMs, h.Error = p.Status, p.LatencyMs, p.Error
	if p.Status == 200 && p.Error == "" {
		if m, lint := stremio.LintManifest(p.Body); lint.Valid {
			h.Online, h.Version = true, m.Version
			h.Types, h.Resources = m.Types, m.ResourceNames()
			h.ConfigurationRequired = h.ConfigurationRequired || m.BehaviorHints.ConfigurationRequired
			h.Configurable = h.Configurable || m.BehaviorHints.Configurable
		} else {
			h.Error = "manifest inválido"
		}
	}
	return h
}

// RegistryStatus returns a copy of the latest catalog check (nil if never run).
func (s *Service) RegistryStatus() *RegistryCheck {
	s.regMu.Lock()
	defer s.regMu.Unlock()
	if s.regCheck == nil {
		return nil
	}
	cp := *s.regCheck
	cp.Items = append([]RegistryHealth(nil), s.regCheck.Items...)
	cp.ByCategory = make(map[string][2]int, len(s.regCheck.ByCategory))
	for k, v := range s.regCheck.ByCategory {
		cp.ByCategory[k] = v
	}
	return &cp
}

// OnlineInLastCheck reports, for the users' catalog, whether an entry answered
// in the latest catalog check (unknown when never checked).
func (s *Service) OnlineInLastCheck(transportURL string) (online, known bool) {
	s.regMu.Lock()
	defer s.regMu.Unlock()
	if s.regCheck == nil || s.regCheck.CheckedAt == nil {
		return false, false
	}
	for _, it := range s.regCheck.Items {
		if it.TransportURL == transportURL {
			return it.Online, true
		}
	}
	return false, false
}
