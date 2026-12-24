package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

// LibraryItem mirrors stremio-core's LibraryItem: an item the user saved or
// watched (temp items are watched without being explicitly added).
type LibraryItem struct {
	ID          string       `json:"id"`
	Type        string       `json:"type"`
	Name        string       `json:"name"`
	Poster      string       `json:"poster,omitempty"`
	PosterShape string       `json:"posterShape"`
	Removed     bool         `json:"removed"`
	Temp        bool         `json:"temp"`
	CTime       time.Time    `json:"ctime"`
	MTime       time.Time    `json:"mtime"`
	State       LibraryState `json:"state"`
}

// LibraryState is the watch state. Times are in milliseconds.
type LibraryState struct {
	LastWatched        *time.Time      `json:"lastWatched,omitempty"`
	TimeWatched        int64           `json:"timeWatched"`
	TimeOffset         int64           `json:"timeOffset"`
	OverallTimeWatched int64           `json:"overallTimeWatched"`
	TimesWatched       int             `json:"timesWatched"`
	FlaggedWatched     int             `json:"flaggedWatched"`
	Duration           int64           `json:"duration"`
	VideoID            string          `json:"videoId,omitempty"`
	WatchedVideos      []string        `json:"watchedVideos"`
	LastStream         json.RawMessage `json:"lastStream,omitempty"`
}

const libCols = `id, type, name, poster, poster_shape, removed, temp, ctime, mtime, last_watched, time_watched, time_offset,
	overall_time_watched, times_watched, flagged_watched, duration, video_id, watched_videos, last_stream`

func scanLibrary(row interface{ Scan(...any) error }) (*LibraryItem, error) {
	var it LibraryItem
	var removed, temp int
	var ctime, mtime int64
	var lastWatched sql.NullInt64
	var watched, lastStream string
	err := row.Scan(&it.ID, &it.Type, &it.Name, &it.Poster, &it.PosterShape, &removed, &temp, &ctime, &mtime, &lastWatched,
		&it.State.TimeWatched, &it.State.TimeOffset, &it.State.OverallTimeWatched, &it.State.TimesWatched, &it.State.FlaggedWatched,
		&it.State.Duration, &it.State.VideoID, &watched, &lastStream)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	it.Removed, it.Temp = removed == 1, temp == 1
	it.CTime, it.MTime = msToTime(ctime), msToTime(mtime)
	it.State.LastWatched = nullMsToTime(lastWatched)
	_ = json.Unmarshal([]byte(watched), &it.State.WatchedVideos)
	if it.State.WatchedVideos == nil {
		it.State.WatchedVideos = []string{}
	}
	if lastStream != "" {
		it.State.LastStream = json.RawMessage(lastStream)
	}
	return &it, nil
}

// GetLibraryItem loads an item (including removed ones).
func (s *Store) GetLibraryItem(ctx context.Context, userID, id string) (*LibraryItem, error) {
	return scanLibrary(s.ro.QueryRowContext(ctx, `SELECT `+libCols+` FROM library_items WHERE user_id = ? AND id = ?`, userID, id))
}

// SaveLibraryItem inserts or replaces an item.
func (s *Store) SaveLibraryItem(ctx context.Context, userID string, it *LibraryItem) error {
	watched, _ := json.Marshal(it.State.WatchedVideos)
	if it.State.WatchedVideos == nil {
		watched = []byte("[]")
	}
	var lastWatched any
	if it.State.LastWatched != nil {
		lastWatched = it.State.LastWatched.UnixMilli()
	}
	if it.PosterShape == "" {
		it.PosterShape = "poster"
	}
	_, err := s.db.ExecContext(ctx, `INSERT INTO library_items (user_id, `+libCols+`)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (user_id, id) DO UPDATE SET type = excluded.type, name = excluded.name, poster = excluded.poster,
			poster_shape = excluded.poster_shape, removed = excluded.removed, temp = excluded.temp, mtime = excluded.mtime,
			last_watched = excluded.last_watched, time_watched = excluded.time_watched, time_offset = excluded.time_offset,
			overall_time_watched = excluded.overall_time_watched, times_watched = excluded.times_watched,
			flagged_watched = excluded.flagged_watched, duration = excluded.duration, video_id = excluded.video_id,
			watched_videos = excluded.watched_videos, last_stream = excluded.last_stream`,
		userID, it.ID, it.Type, it.Name, it.Poster, it.PosterShape, boolInt(it.Removed), boolInt(it.Temp), it.CTime.UnixMilli(), it.MTime.UnixMilli(),
		lastWatched, it.State.TimeWatched, it.State.TimeOffset, it.State.OverallTimeWatched, it.State.TimesWatched, it.State.FlaggedWatched,
		it.State.Duration, it.State.VideoID, string(watched), string(it.State.LastStream))
	return err
}

// LibraryFilter selects library items.
type LibraryFilter struct {
	Type           string
	Sort           string // "lastwatched" (default), "name", "added", "timeswatched"
	IncludeRemoved bool
	IncludeTemp    bool
	OnlyInProgress bool
	Limit          int
	Offset         int
}

// ListLibrary returns items matching the filter.
func (s *Store) ListLibrary(ctx context.Context, userID string, f LibraryFilter) ([]LibraryItem, error) {
	q := `SELECT ` + libCols + ` FROM library_items WHERE user_id = ?`
	args := []any{userID}
	if f.Type != "" {
		q += ` AND type = ?`
		args = append(args, f.Type)
	}
	if f.OnlyInProgress {
		// stremio-core: is_in_continue_watching = type != other && (!removed || temp) && time_offset > 0
		q += ` AND type != 'other' AND (removed = 0 OR temp = 1) AND time_offset > 0`
	} else {
		if !f.IncludeRemoved {
			q += ` AND removed = 0`
		}
		if !f.IncludeTemp {
			q += ` AND temp = 0`
		}
	}
	switch strings.ToLower(f.Sort) {
	case "name":
		q += ` ORDER BY name COLLATE NOCASE`
	case "added":
		q += ` ORDER BY ctime DESC`
	case "timeswatched":
		q += ` ORDER BY times_watched DESC, last_watched DESC`
	default:
		q += ` ORDER BY COALESCE(last_watched, 0) DESC, mtime DESC`
	}
	if f.Limit <= 0 || f.Limit > 1000 {
		f.Limit = 1000
	}
	q += ` LIMIT ? OFFSET ?`
	args = append(args, f.Limit, f.Offset)
	rows, err := s.ro.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []LibraryItem{}
	for rows.Next() {
		it, err := scanLibrary(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *it)
	}
	return out, rows.Err()
}

// DeleteLibraryItem permanently deletes an item.
func (s *Store) DeleteLibraryItem(ctx context.Context, userID, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM library_items WHERE user_id = ? AND id = ?`, userID, id)
	return affected(res, err)
}

// Settings ---------------------------------------------------------------------

// GetSettings returns the raw settings JSON of a user (nil if never saved).
func (s *Store) GetSettings(ctx context.Context, userID string) ([]byte, error) {
	var data string
	err := s.ro.QueryRowContext(ctx, `SELECT data FROM user_settings WHERE user_id = ?`, userID).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return []byte(data), err
}

// PutSettings stores the settings JSON of a user.
func (s *Store) PutSettings(ctx context.Context, userID string, data []byte) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO user_settings (user_id, data, updated_at) VALUES (?, ?, ?)
		ON CONFLICT (user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`, userID, string(data), nowMs())
	return err
}

// Search history -------------------------------------------------------------------

// AddSearch records a query (keeps the 50 most recent).
func (s *Store) AddSearch(ctx context.Context, userID, query string) error {
	if _, err := s.db.ExecContext(ctx, `INSERT INTO search_history (user_id, query, searched_at) VALUES (?, ?, ?)
		ON CONFLICT (user_id, query) DO UPDATE SET searched_at = excluded.searched_at`, userID, query, nowMs()); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM search_history WHERE user_id = ? AND query NOT IN
		(SELECT query FROM search_history WHERE user_id = ? ORDER BY searched_at DESC LIMIT 50)`, userID, userID)
	return err
}

// ListSearches returns recent queries, newest first.
func (s *Store) ListSearches(ctx context.Context, userID string, limit int) ([]string, error) {
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	rows, err := s.ro.QueryContext(ctx, `SELECT query FROM search_history WHERE user_id = ? ORDER BY searched_at DESC LIMIT ?`, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var q string
		if err := rows.Scan(&q); err != nil {
			return nil, err
		}
		out = append(out, q)
	}
	return out, rows.Err()
}

// ClearSearches deletes the search history of a user.
func (s *Store) ClearSearches(ctx context.Context, userID string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM search_history WHERE user_id = ?`, userID)
	return err
}

// DeleteSearch removes one query from the search history of a user.
func (s *Store) DeleteSearch(ctx context.Context, userID, query string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM search_history WHERE user_id = ? AND query = ?`, userID, query)
	return err
}

// Community registry -------------------------------------------------------------

// CommunityAddon is an add-on found in a community collection.
type CommunityAddon struct {
	TransportURL string    `json:"transportUrl"`
	Manifest     string    `json:"-"`
	Source       string    `json:"source"`
	Rank         int       `json:"rank"`
	FetchedAt    time.Time `json:"fetchedAt"`
}

// ReplaceCommunitySource replaces every add-on that came from source.
func (s *Store) ReplaceCommunitySource(ctx context.Context, source string, addons []CommunityAddon) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `DELETE FROM registry_community WHERE source = ?`, source); err != nil {
		return err
	}
	now := nowMs()
	for _, a := range addons {
		if _, err := tx.ExecContext(ctx, `INSERT INTO registry_community (transport_url, manifest, source, rank, fetched_at) VALUES (?, ?, ?, ?, ?)
			ON CONFLICT (transport_url) DO NOTHING`, a.TransportURL, a.Manifest, source, a.Rank, now); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// ListCommunityAddons returns every synced community add-on.
func (s *Store) ListCommunityAddons(ctx context.Context) ([]CommunityAddon, error) {
	rows, err := s.ro.QueryContext(ctx, `SELECT transport_url, manifest, source, rank, fetched_at FROM registry_community ORDER BY source, rank`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CommunityAddon{}
	for rows.Next() {
		var a CommunityAddon
		var fetched int64
		if err := rows.Scan(&a.TransportURL, &a.Manifest, &a.Source, &a.Rank, &fetched); err != nil {
			return nil, err
		}
		a.FetchedAt = msToTime(fetched)
		out = append(out, a)
	}
	return out, rows.Err()
}
