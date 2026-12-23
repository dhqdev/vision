package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// User is an account.
type User struct {
	ID           string     `json:"id"`
	Email        string     `json:"email"`
	Name         string     `json:"name"`
	PasswordHash string     `json:"-"`
	Role         string     `json:"role"`
	SuperAdmin   bool       `json:"superAdmin"`
	Disabled     bool       `json:"disabled"`
	CreatedAt    time.Time  `json:"createdAt"`
	UpdatedAt    time.Time  `json:"updatedAt"`
	LastLoginAt  *time.Time `json:"lastLoginAt,omitempty"`
}

// Roles.
const (
	RoleAdmin = "admin"
	RoleUser  = "user"
)

const userCols = `id, email, name, password_hash, role, super_admin, disabled, created_at, updated_at, last_login_at`

func scanUser(row interface{ Scan(...any) error }) (*User, error) {
	var u User
	var disabled, super int
	var created, updated int64
	var lastLogin sql.NullInt64
	if err := row.Scan(&u.ID, &u.Email, &u.Name, &u.PasswordHash, &u.Role, &super, &disabled, &created, &updated, &lastLogin); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	u.Disabled, u.SuperAdmin = disabled == 1, super == 1
	u.CreatedAt, u.UpdatedAt, u.LastLoginAt = msToTime(created), msToTime(updated), nullMsToTime(lastLogin)
	return &u, nil
}

// CreateUser inserts a user. Email uniqueness is case-insensitive.
func (s *Store) CreateUser(ctx context.Context, u *User) error {
	now := nowMs()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	_, err = tx.ExecContext(ctx, `INSERT INTO users (`+userCols+`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
		u.ID, u.Email, u.Name, u.PasswordHash, u.Role, boolInt(u.SuperAdmin), boolInt(u.Disabled), now, now)
	if isUniqueErr(err) {
		return ErrConflict
	}
	if err != nil {
		return err
	}
	// Every account starts with its main profile (same id as the user).
	if err := insertProfile(ctx, tx, &Profile{ID: u.ID, UserID: u.ID, Name: MainProfileName(u.Name, u.Email), MaxAge: 12}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	u.CreatedAt, u.UpdatedAt = msToTime(now), msToTime(now)
	return nil
}

// GetUserByID loads a user.
func (s *Store) GetUserByID(ctx context.Context, id string) (*User, error) {
	return scanUser(s.ro.QueryRowContext(ctx, `SELECT `+userCols+` FROM users WHERE id = ?`, id))
}

// GetUserByEmail loads a user by email (case-insensitive).
func (s *Store) GetUserByEmail(ctx context.Context, email string) (*User, error) {
	return scanUser(s.ro.QueryRowContext(ctx, `SELECT `+userCols+` FROM users WHERE email = ?`, email))
}

// ListUsers returns every user, oldest first.
func (s *Store) ListUsers(ctx context.Context) ([]User, error) {
	rows, err := s.ro.QueryContext(ctx, `SELECT `+userCols+` FROM users ORDER BY created_at`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []User{}
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *u)
	}
	return out, rows.Err()
}

// CountUsers returns how many accounts exist.
func (s *Store) CountUsers(ctx context.Context) (int, error) {
	var n int
	err := s.ro.QueryRowContext(ctx, `SELECT COUNT(1) FROM users`).Scan(&n)
	return n, err
}

// UpdateUserProfile changes name and email.
func (s *Store) UpdateUserProfile(ctx context.Context, id, name, email string) error {
	res, err := s.db.ExecContext(ctx, `UPDATE users SET name = ?, email = ?, updated_at = ? WHERE id = ?`, name, email, nowMs(), id)
	if isUniqueErr(err) {
		return ErrConflict
	}
	return affected(res, err)
}

// UpdatePassword stores a new password hash.
func (s *Store) UpdatePassword(ctx context.Context, id, hash string) error {
	res, err := s.db.ExecContext(ctx, `UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`, hash, nowMs(), id)
	return affected(res, err)
}

// SetUserRole changes the role.
func (s *Store) SetUserRole(ctx context.Context, id, role string) error {
	res, err := s.db.ExecContext(ctx, `UPDATE users SET role = ?, updated_at = ? WHERE id = ?`, role, nowMs(), id)
	return affected(res, err)
}

// SetSuperAdmin marks the account managed by VISION_SUPERADMIN_* (always an
// enabled admin). Every other account loses the flag.
func (s *Store) SetSuperAdmin(ctx context.Context, id string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := nowMs()
	if _, err := tx.ExecContext(ctx, `UPDATE users SET super_admin = 0, updated_at = ? WHERE super_admin = 1 AND id <> ?`, now, id); err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `UPDATE users SET super_admin = 1, role = 'admin', disabled = 0, updated_at = ? WHERE id = ?`, now, id)
	if err := affected(res, err); err != nil {
		return err
	}
	return tx.Commit()
}

// SetUserDisabled enables or disables an account.
func (s *Store) SetUserDisabled(ctx context.Context, id string, disabled bool) error {
	res, err := s.db.ExecContext(ctx, `UPDATE users SET disabled = ?, updated_at = ? WHERE id = ?`, boolInt(disabled), nowMs(), id)
	return affected(res, err)
}

// TouchLogin records the last access of the account (login, sign-up or token refresh).
func (s *Store) TouchLogin(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE users SET last_login_at = ? WHERE id = ?`, nowMs(), id)
	return err
}

// DeleteUser removes a user and, by cascade, all of their data.
func (s *Store) DeleteUser(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM users WHERE id = ?`, id)
	return affected(res, err)
}

// CountAdmins returns the number of enabled admins.
func (s *Store) CountAdmins(ctx context.Context) (int, error) {
	var n int
	err := s.ro.QueryRowContext(ctx, `SELECT COUNT(1) FROM users WHERE role = 'admin' AND disabled = 0`).Scan(&n)
	return n, err
}

func affected(res sql.Result, err error) error {
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// RefreshToken is a long-lived session token (only its hash is stored).
type RefreshToken struct {
	ID        string
	UserID    string
	TokenHash string
	UserAgent string
	CreatedAt time.Time
	ExpiresAt time.Time
	RevokedAt *time.Time
	IP        string
	// Family is the id of the first token of the session: rotating keeps it,
	// so the panel lists one line per device and can end it as a whole.
	Family string
	// ByAdmin is the super admin who opened this session "as the user".
	ByAdmin string
}

// CreateRefreshToken stores a session.
func (s *Store) CreateRefreshToken(ctx context.Context, t *RefreshToken) error {
	if t.Family == "" {
		t.Family = t.ID
	}
	_, err := s.db.ExecContext(ctx, `INSERT INTO refresh_tokens (id, user_id, token_hash, user_agent, created_at, expires_at, ip, last_used_at, family, by_admin)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		t.ID, t.UserID, t.TokenHash, t.UserAgent, t.CreatedAt.UnixMilli(), t.ExpiresAt.UnixMilli(), t.IP, t.CreatedAt.UnixMilli(), t.Family, t.ByAdmin)
	return err
}

// GetRefreshTokenByHash loads a session by token hash.
func (s *Store) GetRefreshTokenByHash(ctx context.Context, hash string) (*RefreshToken, error) {
	var t RefreshToken
	var created, expires int64
	var revoked sql.NullInt64
	err := s.ro.QueryRowContext(ctx, `SELECT id, user_id, token_hash, user_agent, created_at, expires_at, revoked_at, ip, family, by_admin FROM refresh_tokens WHERE token_hash = ?`, hash).
		Scan(&t.ID, &t.UserID, &t.TokenHash, &t.UserAgent, &created, &expires, &revoked, &t.IP, &t.Family, &t.ByAdmin)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	t.CreatedAt, t.ExpiresAt, t.RevokedAt = msToTime(created), msToTime(expires), nullMsToTime(revoked)
	return &t, nil
}

// RevokeRefreshToken invalidates one session.
func (s *Store) RevokeRefreshToken(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE refresh_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`, nowMs(), id)
	return err
}

// RevokeUserTokens invalidates every session of a user.
func (s *Store) RevokeUserTokens(ctx context.Context, userID string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`, nowMs(), userID)
	return err
}

// SessionActive reports whether an access token already handed out still counts:
// the account exists, is not disabled and the session (the refresh token family)
// was not ended. Tokens from before the session was recorded in them carry no
// family: only the account is checked.
func (s *Store) SessionActive(ctx context.Context, userID, family string) (bool, error) {
	var active bool
	err := s.ro.QueryRowContext(ctx, `SELECT disabled = 0 AND (? = '' OR EXISTS (
			SELECT 1 FROM refresh_tokens t WHERE t.user_id = users.id AND t.family = ? AND t.revoked_at IS NULL))
		FROM users WHERE id = ?`, family, family, userID).Scan(&active)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return active, err
}

// DeleteExpiredTokens purges expired or revoked sessions older than a day.
func (s *Store) DeleteExpiredTokens(ctx context.Context) (int64, error) {
	cutoff := time.Now().Add(-24 * time.Hour).UnixMilli()
	res, err := s.db.ExecContext(ctx, `DELETE FROM refresh_tokens WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)`, nowMs(), cutoff)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}
