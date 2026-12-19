package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

// Profile is one person of an account (like the profiles of a streaming
// service): its own library, progress, settings and search history. The main
// profile of an account has the user's own id, so data from before profiles
// existed belongs to it.
type Profile struct {
	ID        string    `json:"id"`
	UserID    string    `json:"-"`
	Name      string    `json:"name"`
	Avatar    string    `json:"avatar"`
	Kids      bool      `json:"kids"`
	MaxAge    int       `json:"maxAge"`
	PinHash   string    `json:"-"`
	Position  int       `json:"position"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// Main reports whether this is the account's main profile.
func (p *Profile) Main() bool { return p.ID == p.UserID }

const profileCols = `id, user_id, name, avatar, kids, max_age, pin_hash, position, created_at, updated_at`

func scanProfile(row interface{ Scan(...any) error }) (*Profile, error) {
	var p Profile
	var kids int
	var created, updated int64
	if err := row.Scan(&p.ID, &p.UserID, &p.Name, &p.Avatar, &kids, &p.MaxAge, &p.PinHash, &p.Position, &created, &updated); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	p.Kids = kids == 1
	p.CreatedAt, p.UpdatedAt = msToTime(created), msToTime(updated)
	return &p, nil
}

// MainProfileName is the name the main profile starts with: the user's name,
// or the part of the e-mail before the @.
func MainProfileName(name, email string) string {
	n := strings.TrimSpace(name)
	if n == "" {
		n, _, _ = strings.Cut(email, "@")
	}
	if r := []rune(n); len(r) > 20 {
		n = string(r[:20])
	}
	if n == "" {
		n = "Perfil"
	}
	return n
}

func insertProfile(ctx context.Context, ex interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
}, p *Profile) error {
	now := nowMs()
	_, err := ex.ExecContext(ctx, `INSERT INTO profiles (`+profileCols+`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		p.ID, p.UserID, p.Name, p.Avatar, boolInt(p.Kids), p.MaxAge, p.PinHash, p.Position, now, now)
	if isUniqueErr(err) {
		return ErrConflict
	}
	if err == nil {
		p.CreatedAt, p.UpdatedAt = msToTime(now), msToTime(now)
	}
	return err
}

// CreateProfile adds a profile to an account, after the others.
func (s *Store) CreateProfile(ctx context.Context, p *Profile) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(position), 0) + 1 FROM profiles WHERE user_id = ?`, p.UserID).Scan(&p.Position); err != nil {
		return err
	}
	if err := insertProfile(ctx, tx, p); err != nil {
		return err
	}
	return tx.Commit()
}

// EnsureMainProfile creates the main profile of a user that has none (accounts
// created before profiles existed already got one in the migration).
func (s *Store) EnsureMainProfile(ctx context.Context, u *User) (*Profile, error) {
	if p, err := s.GetProfile(ctx, u.ID, u.ID); err == nil {
		return p, nil
	} else if !errors.Is(err, ErrNotFound) {
		return nil, err
	}
	p := &Profile{ID: u.ID, UserID: u.ID, Name: MainProfileName(u.Name, u.Email), MaxAge: 12}
	if err := insertProfile(ctx, s.db, p); err != nil && !errors.Is(err, ErrConflict) {
		return nil, err
	}
	return s.GetProfile(ctx, u.ID, u.ID)
}

// GetProfile loads a profile of the given account.
func (s *Store) GetProfile(ctx context.Context, userID, id string) (*Profile, error) {
	return scanProfile(s.db.QueryRowContext(ctx, `SELECT `+profileCols+` FROM profiles WHERE id = ? AND user_id = ?`, id, userID))
}

// ListProfiles returns the account's profiles, the main one first.
func (s *Store) ListProfiles(ctx context.Context, userID string) ([]Profile, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+profileCols+` FROM profiles WHERE user_id = ? ORDER BY (id = user_id) DESC, position, created_at`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Profile
	for rows.Next() {
		p, err := scanProfile(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *p)
	}
	return out, rows.Err()
}

// CountProfiles returns how many profiles the account has.
func (s *Store) CountProfiles(ctx context.Context, userID string) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM profiles WHERE user_id = ?`, userID).Scan(&n)
	return n, err
}

// UpdateProfile saves name, avatar, kids settings and PIN.
func (s *Store) UpdateProfile(ctx context.Context, p *Profile) error {
	now := nowMs()
	err := affected(s.db.ExecContext(ctx, `UPDATE profiles SET name = ?, avatar = ?, kids = ?, max_age = ?, pin_hash = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
		p.Name, p.Avatar, boolInt(p.Kids), p.MaxAge, p.PinHash, now, p.ID, p.UserID))
	if err == nil {
		p.UpdatedAt = msToTime(now)
	}
	return err
}

// DeleteProfile removes a profile and everything that belongs to it. The main
// profile goes only with the account.
func (s *Store) DeleteProfile(ctx context.Context, userID, id string) error {
	if id == userID {
		return ErrConflict
	}
	return affected(s.db.ExecContext(ctx, `DELETE FROM profiles WHERE id = ? AND user_id = ?`, id, userID))
}
