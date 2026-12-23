package store

import (
	"context"
	"time"
)

// TitleName is the Portuguese name of a title ("": TMDB does not know it).
type TitleName struct{ Type, ID, Name string }

// TitleNames returns the known names, dropping what is old: the ones checked
// before `before` and the titles not found before `missing`.
func (s *Store) TitleNames(ctx context.Context, before, missing time.Time) ([]TitleName, error) {
	if _, err := s.db.ExecContext(ctx, `DELETE FROM title_names WHERE checked_at < ? OR (name = '' AND checked_at < ?)`, before.Unix(), missing.Unix()); err != nil {
		return nil, err
	}
	rows, err := s.ro.QueryContext(ctx, `SELECT type, id, name FROM title_names`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []TitleName
	for rows.Next() {
		var n TitleName
		if err := rows.Scan(&n.Type, &n.ID, &n.Name); err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

// SaveTitleName records the Portuguese name of a title.
func (s *Store) SaveTitleName(ctx context.Context, n TitleName) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO title_names (type, id, name, checked_at) VALUES (?, ?, ?, ?)
		ON CONFLICT (type, id) DO UPDATE SET name = excluded.name, checked_at = excluded.checked_at`, n.Type, n.ID, n.Name, time.Now().Unix())
	return err
}
