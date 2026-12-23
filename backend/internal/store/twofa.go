package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

// TwoFactor is the authenticator app of a panel account.
type TwoFactor struct {
	UserID   string
	Secret   string
	Active   bool
	Recovery []string // hashes of the unused recovery codes
	LastStep int64    // last accepted TOTP time step (a code works once)
}

// GetTwoFactor loads the 2FA of an account (ErrNotFound when never set up).
func (s *Store) GetTwoFactor(ctx context.Context, userID string) (*TwoFactor, error) {
	var t TwoFactor
	var active int
	var rec string
	err := s.ro.QueryRowContext(ctx, `SELECT user_id, secret, active, recovery, last_step FROM admin_2fa WHERE user_id = ?`, userID).
		Scan(&t.UserID, &t.Secret, &active, &rec, &t.LastStep)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	t.Active = active == 1
	_ = json.Unmarshal([]byte(rec), &t.Recovery)
	return &t, nil
}

// SaveTwoFactor creates or replaces the 2FA of an account.
func (s *Store) SaveTwoFactor(ctx context.Context, t *TwoFactor) error {
	rec, _ := json.Marshal(t.Recovery)
	if t.Recovery == nil {
		rec = []byte("[]")
	}
	now := nowMs()
	_, err := s.db.ExecContext(ctx, `INSERT INTO admin_2fa (user_id, secret, active, recovery, last_step, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (user_id) DO UPDATE SET secret = excluded.secret, active = excluded.active, recovery = excluded.recovery,
			last_step = excluded.last_step, updated_at = excluded.updated_at`,
		t.UserID, t.Secret, boolInt(t.Active), string(rec), t.LastStep, now, now)
	return err
}

// DeleteTwoFactor turns the 2FA off (and forgets the remembered devices).
func (s *Store) DeleteTwoFactor(ctx context.Context, userID string) error {
	if _, err := s.db.ExecContext(ctx, `DELETE FROM admin_devices WHERE user_id = ?`, userID); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM admin_2fa WHERE user_id = ?`, userID)
	return err
}

// TrustedDevice is a browser that does not need the code again.
type TrustedDevice struct {
	ID         int64     `json:"id"`
	Name       string    `json:"name"`
	IP         string    `json:"ip"`
	CreatedAt  time.Time `json:"createdAt"`
	LastUsedAt time.Time `json:"lastUsedAt"`
	Current    bool      `json:"current"`
	hash       string
}

// maxTrustedDevices per account: the least recently used goes.
const maxTrustedDevices = 10

// AddTrustedDevice remembers a device (only the token hash is stored).
func (s *Store) AddTrustedDevice(ctx context.Context, userID, tokenHash, name, ip string) (int64, error) {
	now := nowMs()
	res, err := s.db.ExecContext(ctx, `INSERT INTO admin_devices (user_id, token_hash, name, ip, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?)`,
		userID, tokenHash, name, ip, now, now)
	if err != nil {
		return 0, err
	}
	id, _ := res.LastInsertId()
	_, err = s.db.ExecContext(ctx, `DELETE FROM admin_devices WHERE user_id = ? AND id NOT IN
		(SELECT id FROM admin_devices WHERE user_id = ? ORDER BY last_used_at DESC LIMIT ?)`, userID, userID, maxTrustedDevices)
	return id, err
}

// UseTrustedDevice checks a remembered device: it must belong to the user and
// have been used within maxIdle. Using it renews the deadline.
func (s *Store) UseTrustedDevice(ctx context.Context, userID, tokenHash, ip string, maxIdle time.Duration) (int64, bool) {
	var id, last int64
	err := s.ro.QueryRowContext(ctx, `SELECT id, last_used_at FROM admin_devices WHERE user_id = ? AND token_hash = ?`, userID, tokenHash).Scan(&id, &last)
	if err != nil {
		return 0, false
	}
	if time.Since(time.UnixMilli(last)) > maxIdle {
		_, _ = s.db.ExecContext(ctx, `DELETE FROM admin_devices WHERE id = ?`, id)
		return 0, false
	}
	// Writing on every request is wasteful: once a minute is plenty.
	if time.Since(time.UnixMilli(last)) > time.Minute {
		_, _ = s.db.ExecContext(ctx, `UPDATE admin_devices SET last_used_at = ?, ip = ? WHERE id = ?`, nowMs(), ip, id)
	}
	return id, true
}

// ListTrustedDevices returns the remembered devices of an account.
func (s *Store) ListTrustedDevices(ctx context.Context, userID string, currentID int64) ([]TrustedDevice, error) {
	rows, err := s.ro.QueryContext(ctx, `SELECT id, name, ip, created_at, last_used_at FROM admin_devices WHERE user_id = ? ORDER BY last_used_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []TrustedDevice{}
	for rows.Next() {
		var d TrustedDevice
		var c, u int64
		if err := rows.Scan(&d.ID, &d.Name, &d.IP, &c, &u); err != nil {
			return nil, err
		}
		d.CreatedAt, d.LastUsedAt, d.Current = msToTime(c), msToTime(u), d.ID == currentID
		out = append(out, d)
	}
	return out, rows.Err()
}

// ForgetTrustedDevices removes one remembered device (id > 0) or all of them.
func (s *Store) ForgetTrustedDevices(ctx context.Context, userID string, id int64) error {
	if id > 0 {
		res, err := s.db.ExecContext(ctx, `DELETE FROM admin_devices WHERE user_id = ? AND id = ?`, userID, id)
		return affected(res, err)
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM admin_devices WHERE user_id = ?`, userID)
	return err
}
