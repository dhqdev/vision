package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// UserAddon is an add-on installed by a user.
type UserAddon struct {
	UserID       string
	Key          string
	TransportURL string
	Manifest     string // raw manifest JSON
	RegistryID   string
	Official     bool
	Protected    bool
	Enabled      bool
	Position     int
	InstalledAt  time.Time
	UpdatedAt    time.Time
}

const addonCols = `user_id, addon_key, transport_url, manifest, registry_id, official, protected, enabled, position, installed_at, updated_at`

func scanAddon(row interface{ Scan(...any) error }) (*UserAddon, error) {
	var a UserAddon
	var official, protected, enabled int
	var installed, updated int64
	err := row.Scan(&a.UserID, &a.Key, &a.TransportURL, &a.Manifest, &a.RegistryID, &official, &protected, &enabled, &a.Position, &installed, &updated)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	a.Official, a.Protected, a.Enabled = official == 1, protected == 1, enabled == 1
	a.InstalledAt, a.UpdatedAt = msToTime(installed), msToTime(updated)
	return &a, nil
}

// ListUserAddons returns the user's add-ons in collection order.
func (s *Store) ListUserAddons(ctx context.Context, userID string) ([]UserAddon, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+addonCols+` FROM user_addons WHERE user_id = ? ORDER BY position, installed_at`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []UserAddon{}
	for rows.Next() {
		a, err := scanAddon(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *a)
	}
	return out, rows.Err()
}

// GetUserAddon loads one installed add-on.
func (s *Store) GetUserAddon(ctx context.Context, userID, key string) (*UserAddon, error) {
	return scanAddon(s.db.QueryRowContext(ctx, `SELECT `+addonCols+` FROM user_addons WHERE user_id = ? AND addon_key = ?`, userID, key))
}

// UpsertUserAddon installs or updates an add-on. New add-ons go to the end of
// the collection unless Position is >= 0 and the row already exists.
func (s *Store) UpsertUserAddon(ctx context.Context, a *UserAddon) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := nowMs()
	var pos sql.NullInt64
	err = tx.QueryRowContext(ctx, `SELECT position FROM user_addons WHERE user_id = ? AND addon_key = ?`, a.UserID, a.Key).Scan(&pos)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		var max sql.NullInt64
		if err := tx.QueryRowContext(ctx, `SELECT MAX(position) FROM user_addons WHERE user_id = ?`, a.UserID).Scan(&max); err != nil {
			return err
		}
		a.Position = int(max.Int64) + 1
		if !max.Valid {
			a.Position = 0
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO user_addons (`+addonCols+`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			a.UserID, a.Key, a.TransportURL, a.Manifest, a.RegistryID, boolInt(a.Official), boolInt(a.Protected), boolInt(a.Enabled), a.Position, now, now)
		a.InstalledAt = msToTime(now)
	case err != nil:
		return err
	default:
		a.Position = int(pos.Int64)
		_, err = tx.ExecContext(ctx, `UPDATE user_addons SET transport_url = ?, manifest = ?, registry_id = ?, official = ?, protected = ?, enabled = ?, updated_at = ? WHERE user_id = ? AND addon_key = ?`,
			a.TransportURL, a.Manifest, a.RegistryID, boolInt(a.Official), boolInt(a.Protected), boolInt(a.Enabled), now, a.UserID, a.Key)
	}
	if err != nil {
		return err
	}
	a.UpdatedAt = msToTime(now)
	return tx.Commit()
}

// UpdateAddonManifest refreshes the stored manifest.
func (s *Store) UpdateAddonManifest(ctx context.Context, userID, key, manifest string) error {
	res, err := s.db.ExecContext(ctx, `UPDATE user_addons SET manifest = ?, updated_at = ? WHERE user_id = ? AND addon_key = ?`, manifest, nowMs(), userID, key)
	return affected(res, err)
}

// SetAddonEnabled toggles an add-on.
func (s *Store) SetAddonEnabled(ctx context.Context, userID, key string, enabled bool) error {
	res, err := s.db.ExecContext(ctx, `UPDATE user_addons SET enabled = ?, updated_at = ? WHERE user_id = ? AND addon_key = ?`, boolInt(enabled), nowMs(), userID, key)
	return affected(res, err)
}

// DeleteUserAddon uninstalls an add-on.
func (s *Store) DeleteUserAddon(ctx context.Context, userID, key string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM user_addons WHERE user_id = ? AND addon_key = ?`, userID, key)
	return affected(res, err)
}

// DeleteAllUserAddons removes every add-on of a user.
func (s *Store) DeleteAllUserAddons(ctx context.Context, userID string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM user_addons WHERE user_id = ?`, userID)
	return err
}

// ReorderUserAddons rewrites positions following keys. Keys not listed keep
// their relative order after the listed ones.
func (s *Store) ReorderUserAddons(ctx context.Context, userID string, keys []string) error {
	current, err := s.ListUserAddons(ctx, userID)
	if err != nil {
		return err
	}
	order := make([]string, 0, len(current))
	seen := map[string]bool{}
	exists := map[string]bool{}
	for _, a := range current {
		exists[a.Key] = true
	}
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
		if _, err := tx.ExecContext(ctx, `UPDATE user_addons SET position = ? WHERE user_id = ? AND addon_key = ?`, i, userID, k); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// CountAddonInstalls returns how many users installed each transport URL.
func (s *Store) CountAddonInstalls(ctx context.Context) (map[string]int, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT transport_url, COUNT(1) FROM user_addons GROUP BY transport_url`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var u string
		var n int
		if err := rows.Scan(&u, &n); err != nil {
			return nil, err
		}
		out[u] = n
	}
	return out, rows.Err()
}
