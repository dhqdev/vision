// Package library implements the library and watch-progress rules of
// stremio-core (LibraryItem / player state updates).
package library

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/dhqdev/vision/backend/internal/store"
)

// Thresholds from stremio-core constants.rs.
const (
	WatchedThreshold = 0.7 // WATCHED_THRESHOLD_COEF
	CreditsThreshold = 0.9 // CREDITS_THRESHOLD_COEF
	// maxProgressDelta caps how much a single progress report can add to
	// time watched, so seeking forward does not count as watching.
	maxProgressDelta = 90 * time.Second
)

// Service manages library items.
type Service struct {
	store *store.Store
	now   func() time.Time
}

// New creates the service.
func New(s *store.Store) *Service { return &Service{store: s, now: time.Now} }

// MetaInput is the minimal meta data needed to create a library item.
type MetaInput struct {
	ID          string `json:"id"`
	Type        string `json:"type"`
	Name        string `json:"name"`
	Poster      string `json:"poster,omitempty"`
	PosterShape string `json:"posterShape,omitempty"`
}

// ErrInvalid is returned for bad input.
var ErrInvalid = errors.New("id, type and name are required")

// ErrBadProgress is returned for negative times.
var ErrBadProgress = errors.New("timeOffset and duration must be positive")

func (s *Service) getOrNew(ctx context.Context, userID string, m MetaInput) (*store.LibraryItem, bool, error) {
	it, err := s.store.GetLibraryItem(ctx, userID, m.ID)
	if err == nil {
		if m.Name != "" {
			it.Name = m.Name
		}
		if m.Poster != "" {
			it.Poster = m.Poster
		}
		if m.PosterShape != "" {
			it.PosterShape = m.PosterShape
		}
		return it, false, nil
	}
	if !errors.Is(err, store.ErrNotFound) {
		return nil, false, err
	}
	if m.ID == "" || m.Type == "" || m.Name == "" {
		return nil, false, ErrInvalid
	}
	now := s.now().UTC()
	return &store.LibraryItem{
		ID: m.ID, Type: m.Type, Name: m.Name, Poster: m.Poster, PosterShape: m.PosterShape,
		Removed: true, Temp: true, CTime: now, MTime: now,
		State: store.LibraryState{WatchedVideos: []string{}},
	}, true, nil
}

// Add puts an item in the library (or restores a removed one).
func (s *Service) Add(ctx context.Context, userID string, m MetaInput) (*store.LibraryItem, error) {
	it, _, err := s.getOrNew(ctx, userID, m)
	if err != nil {
		return nil, err
	}
	it.Removed, it.Temp = false, false
	it.MTime = s.now().UTC()
	if err := s.store.SaveLibraryItem(ctx, userID, it); err != nil {
		return nil, err
	}
	return it, nil
}

// Remove marks an item as removed (kept for watch history like Stremio does).
func (s *Service) Remove(ctx context.Context, userID, id string) (*store.LibraryItem, error) {
	it, err := s.store.GetLibraryItem(ctx, userID, id)
	if err != nil {
		return nil, err
	}
	it.Removed, it.Temp = true, false
	it.MTime = s.now().UTC()
	return it, s.store.SaveLibraryItem(ctx, userID, it)
}

// Purge deletes an item permanently.
func (s *Service) Purge(ctx context.Context, userID, id string) error {
	return s.store.DeleteLibraryItem(ctx, userID, id)
}

// Get returns an item.
func (s *Service) Get(ctx context.Context, userID, id string) (*store.LibraryItem, error) {
	return s.store.GetLibraryItem(ctx, userID, id)
}

// List returns library items.
func (s *Service) List(ctx context.Context, userID string, f store.LibraryFilter) ([]store.LibraryItem, error) {
	return s.store.ListLibrary(ctx, userID, f)
}

// ContinueWatching returns items with a resume position, most recent first.
func (s *Service) ContinueWatching(ctx context.Context, userID string, limit int) ([]store.LibraryItem, error) {
	return s.store.ListLibrary(ctx, userID, store.LibraryFilter{OnlyInProgress: true, Limit: limit})
}

// ProgressInput is sent periodically by the player.
type ProgressInput struct {
	MetaInput
	VideoID    string          `json:"videoId"`
	TimeOffset int64           `json:"timeOffset"` // ms
	Duration   int64           `json:"duration"`   // ms
	Stream     json.RawMessage `json:"stream,omitempty"`
}

// ProgressResult reports what changed.
type ProgressResult struct {
	Item        *store.LibraryItem `json:"item"`
	JustWatched bool               `json:"justWatched"`
	Finished    bool               `json:"finished"`
}

// UpdateProgress applies a player progress report.
func (s *Service) UpdateProgress(ctx context.Context, userID string, in ProgressInput) (*ProgressResult, error) {
	if in.TimeOffset < 0 || in.Duration < 0 {
		return nil, ErrBadProgress
	}
	it, _, err := s.getOrNew(ctx, userID, in.MetaInput)
	if err != nil {
		return nil, err
	}
	now := s.now().UTC()
	videoID := in.VideoID
	if videoID == "" {
		videoID = it.ID
	}
	st := &it.State
	if st.VideoID != videoID {
		// A different video (next episode): restart per-video counters.
		st.VideoID = videoID
		st.TimeWatched = 0
		st.FlaggedWatched = 0
		st.TimeOffset = 0
	}
	delta := in.TimeOffset - st.TimeOffset
	if delta > 0 && delta <= maxProgressDelta.Milliseconds() {
		st.TimeWatched += delta
		st.OverallTimeWatched += delta
	}
	st.TimeOffset = in.TimeOffset
	if in.Duration > 0 {
		st.Duration = in.Duration
	}
	st.LastWatched = &now
	if len(in.Stream) > 0 && json.Valid(in.Stream) {
		st.LastStream = in.Stream
	}
	res := &ProgressResult{Item: it}
	if st.Duration > 0 && st.FlaggedWatched == 0 && float64(st.TimeWatched) > float64(st.Duration)*WatchedThreshold {
		st.FlaggedWatched = 1
		st.TimesWatched++
		st.WatchedVideos = addUnique(st.WatchedVideos, videoID)
		res.JustWatched = true
	}
	if st.Duration > 0 && float64(in.TimeOffset) >= float64(st.Duration)*CreditsThreshold {
		// Reached the credits: drop the resume point so the item leaves
		// "continue watching" (series move on to the next episode instead).
		st.TimeOffset = 0
		res.Finished = true
	}
	it.MTime = now
	if err := s.store.SaveLibraryItem(ctx, userID, it); err != nil {
		return nil, err
	}
	return res, nil
}

// MarkWatched marks the whole item (videoIDs empty) or specific videos.
func (s *Service) MarkWatched(ctx context.Context, userID string, m MetaInput, videoIDs []string, watched bool) (*store.LibraryItem, error) {
	it, _, err := s.getOrNew(ctx, userID, m)
	if err != nil {
		return nil, err
	}
	st := &it.State
	now := s.now().UTC()
	if len(videoIDs) == 0 {
		if watched {
			if st.TimesWatched == 0 {
				st.TimesWatched = 1
			}
			st.FlaggedWatched = 1
			st.WatchedVideos = addUnique(st.WatchedVideos, it.ID)
			st.LastWatched = &now
		} else {
			st.TimesWatched, st.FlaggedWatched, st.TimeWatched = 0, 0, 0
			st.WatchedVideos = []string{}
		}
	} else {
		for _, v := range videoIDs {
			v = strings.TrimSpace(v)
			if v == "" {
				continue
			}
			if watched {
				st.WatchedVideos = addUnique(st.WatchedVideos, v)
			} else {
				st.WatchedVideos = removeValue(st.WatchedVideos, v)
			}
		}
		if watched && st.LastWatched == nil {
			st.LastWatched = &now
		}
	}
	it.MTime = now
	if err := s.store.SaveLibraryItem(ctx, userID, it); err != nil {
		return nil, err
	}
	return it, nil
}

// Dismiss removes an item from "continue watching".
func (s *Service) Dismiss(ctx context.Context, userID, id string) (*store.LibraryItem, error) {
	it, err := s.store.GetLibraryItem(ctx, userID, id)
	if err != nil {
		return nil, err
	}
	it.State.TimeOffset = 0
	it.MTime = s.now().UTC()
	return it, s.store.SaveLibraryItem(ctx, userID, it)
}

func addUnique(list []string, v string) []string {
	for _, x := range list {
		if x == v {
			return list
		}
	}
	return append(list, v)
}

func removeValue(list []string, v string) []string {
	out := list[:0]
	for _, x := range list {
		if x != v {
			out = append(out, x)
		}
	}
	return out
}

// Settings -------------------------------------------------------------------

// Settings are the user's preferences.
type Settings struct {
	InterfaceLanguage   string   `json:"interfaceLanguage"`
	SubtitleLanguages   []string `json:"subtitleLanguages"`
	AudioLanguage       string   `json:"audioLanguage"`
	PreferredQuality    string   `json:"preferredQuality"`
	StreamSort          string   `json:"streamSort"`
	HideP2P             bool     `json:"hideP2P"`
	AutoplayNextEpisode bool     `json:"autoplayNextEpisode"`
	PreferTranscode     bool     `json:"preferTranscode"`
	SubtitleSize        int      `json:"subtitleSize"`
	SubtitleOffsetMs    int      `json:"subtitleOffsetMs"`
	ShowAdult           bool     `json:"showAdult"`
	// TVReminderMinutes: how long before a game or show the notification goes out.
	TVReminderMinutes int `json:"tvReminderMinutes"`
}

// DefaultSettings for a new user (Brazilian Portuguese first).
func DefaultSettings() Settings {
	return Settings{
		InterfaceLanguage: "pt-BR", SubtitleLanguages: []string{"pt-BR", "en"}, AudioLanguage: "pt-BR",
		PreferredQuality: "1080p", StreamSort: "auto", AutoplayNextEpisode: true, SubtitleSize: 100,
		TVReminderMinutes: 10,
	}
}

// Validate normalizes settings.
func (st *Settings) Validate() error {
	switch st.StreamSort {
	case "auto", "addon", "quality", "seeders", "size":
	default:
		return errors.New("streamSort must be auto, addon, quality, seeders or size")
	}
	switch st.PreferredQuality {
	case "", "4K", "1080p", "720p", "480p", "any":
	default:
		return errors.New("preferredQuality must be 4K, 1080p, 720p, 480p or any")
	}
	if st.SubtitleSize < 50 || st.SubtitleSize > 300 {
		return errors.New("subtitleSize must be between 50 and 300")
	}
	if st.SubtitleOffsetMs < -60000 || st.SubtitleOffsetMs > 60000 {
		return errors.New("subtitleOffsetMs must be within ±60000")
	}
	if st.TVReminderMinutes < 0 || st.TVReminderMinutes > 120 {
		return errors.New("tvReminderMinutes must be between 0 and 120")
	}
	if len(st.SubtitleLanguages) > 10 {
		st.SubtitleLanguages = st.SubtitleLanguages[:10]
	}
	return nil
}

// GetSettings returns stored settings merged over defaults.
func (s *Service) GetSettings(ctx context.Context, userID string) (Settings, error) {
	st := DefaultSettings()
	raw, err := s.store.GetSettings(ctx, userID)
	if err != nil {
		return st, err
	}
	if raw != nil {
		_ = json.Unmarshal(raw, &st)
	}
	return st, nil
}

// PatchSettings merges a JSON patch into the current settings.
func (s *Service) PatchSettings(ctx context.Context, userID string, patch json.RawMessage) (Settings, error) {
	st, err := s.GetSettings(ctx, userID)
	if err != nil {
		return st, err
	}
	if err := json.Unmarshal(patch, &st); err != nil {
		return st, errors.New("invalid settings JSON")
	}
	if err := st.Validate(); err != nil {
		return st, err
	}
	b, _ := json.Marshal(st)
	return st, s.store.PutSettings(ctx, userID, b)
}

// ResetSettings restores defaults.
func (s *Service) ResetSettings(ctx context.Context, userID string) (Settings, error) {
	st := DefaultSettings()
	b, _ := json.Marshal(st)
	return st, s.store.PutSettings(ctx, userID, b)
}
