package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// Comment is one comment under a title.
type Comment struct {
	ID        int64  `json:"id"`
	ItemType  string `json:"-"`
	ItemID    string `json:"-"`
	UserID    string `json:"-"`
	ProfileID string `json:"-"`
	Author    string `json:"author"`
	Avatar    string `json:"avatar"`
	Text      string `json:"text"`
	Spoiler   bool   `json:"spoiler"`
	CreatedAt int64  `json:"createdAt"`
}

const commentCols = `id, item_type, item_id, user_id, profile_id, author, avatar, text, spoiler, created_at`

func scanComment(row interface{ Scan(...any) error }) (*Comment, error) {
	var c Comment
	var spoiler int
	if err := row.Scan(&c.ID, &c.ItemType, &c.ItemID, &c.UserID, &c.ProfileID, &c.Author, &c.Avatar, &c.Text, &spoiler, &c.CreatedAt); err != nil {
		return nil, err
	}
	c.Spoiler = spoiler != 0
	return &c, nil
}

// AddComment saves c, filling its id and creation time.
func (s *Store) AddComment(ctx context.Context, c *Comment) error {
	c.CreatedAt = time.Now().UnixMilli()
	res, err := s.db.ExecContext(ctx,
		`INSERT INTO comments (item_type, item_id, user_id, profile_id, author, avatar, text, spoiler, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		c.ItemType, c.ItemID, c.UserID, c.ProfileID, c.Author, c.Avatar, c.Text, boolInt(c.Spoiler), c.CreatedAt)
	if err != nil {
		return err
	}
	c.ID, err = res.LastInsertId()
	return err
}

// GetComment returns one comment.
func (s *Store) GetComment(ctx context.Context, id int64) (*Comment, error) {
	c, err := scanComment(s.db.QueryRowContext(ctx, `SELECT `+commentCols+` FROM comments WHERE id = ?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return c, err
}

// ListComments returns the newest comments of a title older than before
// (0 = from the newest), whether there are more, and how many there are in all.
func (s *Store) ListComments(ctx context.Context, itemID string, before int64, limit int) ([]Comment, bool, int, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	if before <= 0 {
		before = 1<<62 - 1
	}
	rows, err := s.db.QueryContext(ctx,
		`SELECT `+commentCols+` FROM comments WHERE item_id = ? AND id < ? ORDER BY id DESC LIMIT ?`, itemID, before, limit+1)
	if err != nil {
		return nil, false, 0, err
	}
	defer rows.Close()
	out := []Comment{}
	for rows.Next() {
		c, err := scanComment(rows)
		if err != nil {
			return nil, false, 0, err
		}
		out = append(out, *c)
	}
	if err := rows.Err(); err != nil {
		return nil, false, 0, err
	}
	more := len(out) > limit
	if more {
		out = out[:limit]
	}
	var total int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM comments WHERE item_id = ?`, itemID).Scan(&total); err != nil {
		return nil, false, 0, err
	}
	return out, more, total, nil
}

// LastCommentAt is when the profile last commented (zero if never).
func (s *Store) LastCommentAt(ctx context.Context, profileID string) (time.Time, error) {
	var at sql.NullInt64
	err := s.db.QueryRowContext(ctx, `SELECT MAX(created_at) FROM comments WHERE profile_id = ?`, profileID).Scan(&at)
	if err != nil || !at.Valid {
		return time.Time{}, err
	}
	return time.UnixMilli(at.Int64), nil
}

// DeleteComment removes a comment.
func (s *Store) DeleteComment(ctx context.Context, id int64) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM comments WHERE id = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}
