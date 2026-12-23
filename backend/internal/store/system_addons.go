package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// SystemAddon is an add-on managed by the super admin and active for every
// user, together with the result of its latest health check.
type SystemAddon struct {
	Key          string
	TransportURL string
	Manifest     string // raw manifest JSON; empty until a valid one was fetched
	RegistryID   string
	Note         string
	Section      string // forced app section ("" = automatic)
	Enabled      bool
	Position     int
	AddedAt      time.Time
	UpdatedAt    time.Time

	CheckAt         *time.Time
	CheckStatus     int // HTTP status of the manifest request (0 = network error / never)
	CheckLatencyMs  int64
	CheckError      string
	StreamStatus    int // HTTP status of the sample stream request (0 = not tested)
	StreamCount     int // streams returned by the sample request (-1 = not tested)
	StreamLatencyMs int64
	LastOKAt        *time.Time
	ChecksTotal     int
	ChecksOK        int
}

// SystemAddonCheck is the outcome of one health check.
type SystemAddonCheck struct {
	At              time.Time
	Status          int
	LatencyMs       int64
	Error           string
	StreamStatus    int
	StreamCount     int
	StreamLatencyMs int64
	OK              bool
	Manifest        string // new manifest to store; empty keeps the current one
}

const systemCols = `addon_key, transport_url, manifest, registry_id, note, enabled, position, added_at, updated_at,
	check_at, check_status, check_latency_ms, check_error, stream_status, stream_count, stream_latency_ms,
	last_ok_at, checks_total, checks_ok, section`

func scanSystemAddon(row interface{ Scan(...any) error }) (*SystemAddon, error) {
	var a SystemAddon
	var enabled int
	var added, updated int64
	var checkAt, lastOK sql.NullInt64
	err := row.Scan(&a.Key, &a.TransportURL, &a.Manifest, &a.RegistryID, &a.Note, &enabled, &a.Position, &added, &updated,
		&checkAt, &a.CheckStatus, &a.CheckLatencyMs, &a.CheckError, &a.StreamStatus, &a.StreamCount, &a.StreamLatencyMs,
		&lastOK, &a.ChecksTotal, &a.ChecksOK, &a.Section)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	a.Enabled = enabled == 1
	a.AddedAt, a.UpdatedAt = msToTime(added), msToTime(updated)
	a.CheckAt, a.LastOKAt = nullMsToTime(checkAt), nullMsToTime(lastOK)
	return &a, nil
}

// ListSystemAddons returns the system add-ons in order.
func (s *Store) ListSystemAddons(ctx context.Context) ([]SystemAddon, error) {
	rows, err := s.ro.QueryContext(ctx, `SELECT `+systemCols+` FROM system_addons ORDER BY position, added_at`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SystemAddon{}
	for rows.Next() {
		a, err := scanSystemAddon(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *a)
	}
	return out, rows.Err()
}

// GetSystemAddon loads one system add-on.
func (s *Store) GetSystemAddon(ctx context.Context, key string) (*SystemAddon, error) {
	return scanSystemAddon(s.ro.QueryRowContext(ctx, `SELECT `+systemCols+` FROM system_addons WHERE addon_key = ?`, key))
}

// InsertSystemAddon appends a system add-on at the end of the list.
func (s *Store) InsertSystemAddon(ctx context.Context, a *SystemAddon) error {
	now := nowMs()
	_, err := s.db.ExecContext(ctx, `INSERT INTO system_addons
		(addon_key, transport_url, manifest, registry_id, note, enabled, position, added_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position) + 1, 0) FROM system_addons), ?, ?)`,
		a.Key, a.TransportURL, a.Manifest, a.RegistryID, a.Note, boolInt(a.Enabled), now, now)
	if isUniqueErr(err) {
		return ErrConflict
	}
	return err
}

// UpdateSystemAddonURL replaces the transport URL (e.g. a re-configured add-on)
// and therefore its key; position, status counters and note are kept.
func (s *Store) UpdateSystemAddonURL(ctx context.Context, oldKey, newKey, url, manifest, registryID string) error {
	res, err := s.db.ExecContext(ctx, `UPDATE system_addons
		SET addon_key = ?, transport_url = ?, manifest = ?, registry_id = ?, updated_at = ?,
		    check_at = NULL, check_status = 0, check_error = '', stream_status = 0, stream_count = -1
		WHERE addon_key = ?`, newKey, url, manifest, registryID, nowMs(), oldKey)
	if isUniqueErr(err) {
		return ErrConflict
	}
	return affected(res, err)
}

// UpdateSystemAddon changes the enabled flag and the note.
func (s *Store) UpdateSystemAddon(ctx context.Context, key string, enabled bool, note string) error {
	res, err := s.db.ExecContext(ctx, `UPDATE system_addons SET enabled = ?, note = ?, updated_at = ? WHERE addon_key = ?`,
		boolInt(enabled), note, nowMs(), key)
	return affected(res, err)
}

// RecordSystemAddonCheck stores the result of a health check.
func (s *Store) RecordSystemAddonCheck(ctx context.Context, key string, c SystemAddonCheck) error {
	at := c.At.UnixMilli()
	var lastOK any
	if c.OK {
		lastOK = at
	}
	res, err := s.db.ExecContext(ctx, `UPDATE system_addons SET
		check_at = ?, check_status = ?, check_latency_ms = ?, check_error = ?,
		stream_status = ?, stream_count = ?, stream_latency_ms = ?,
		last_ok_at = COALESCE(?, last_ok_at),
		checks_total = checks_total + 1, checks_ok = checks_ok + ?,
		manifest = CASE WHEN ? <> '' THEN ? ELSE manifest END
		WHERE addon_key = ?`,
		at, c.Status, c.LatencyMs, c.Error, c.StreamStatus, c.StreamCount, c.StreamLatencyMs,
		lastOK, boolInt(c.OK), c.Manifest, c.Manifest, key)
	return affected(res, err)
}

// DeleteSystemAddon removes a system add-on.
func (s *Store) DeleteSystemAddon(ctx context.Context, key string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM system_addons WHERE addon_key = ?`, key)
	return affected(res, err)
}

// ReorderSystemAddons rewrites positions following keys; unlisted keys keep
// their relative order after the listed ones.
func (s *Store) ReorderSystemAddons(ctx context.Context, keys []string) error {
	current, err := s.ListSystemAddons(ctx)
	if err != nil {
		return err
	}
	exists := map[string]bool{}
	for _, a := range current {
		exists[a.Key] = true
	}
	order := make([]string, 0, len(current))
	seen := map[string]bool{}
	for _, k := range keys {
		if exists[k] && !seen[k] {
			order = append(order, k)
			seen[k] = true
		}
	}
	for _, a := range current {
		if !seen[a.Key] {
			order = append(order, a.Key)
		}
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for i, k := range order {
		if _, err := tx.ExecContext(ctx, `UPDATE system_addons SET position = ? WHERE addon_key = ?`, i, k); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// GetState reads an internal key (ErrNotFound when absent).
func (s *Store) GetState(ctx context.Context, key string) (string, error) {
	var v string
	err := s.ro.QueryRowContext(ctx, `SELECT value FROM app_state WHERE key = ?`, key).Scan(&v)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrNotFound
	}
	return v, err
}

// SetState writes an internal key.
func (s *Store) SetState(ctx context.Context, key, value string) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO app_state (key, value) VALUES (?, ?)
		ON CONFLICT (key) DO UPDATE SET value = excluded.value`, key, value)
	return err
}

// SetSystemAddonSection forces (or, with "", clears) the app section of a system add-on.
func (s *Store) SetSystemAddonSection(ctx context.Context, key, section string) error {
	res, err := s.db.ExecContext(ctx, `UPDATE system_addons SET section = ?, updated_at = ? WHERE addon_key = ?`, section, nowMs(), key)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}
