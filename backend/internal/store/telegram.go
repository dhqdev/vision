package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

// Telegram archive statuses.
const (
	TelegramPending  = "pendente"
	TelegramSending  = "enviando"
	TelegramDone     = "concluido"
	TelegramFailed   = "falhou"
	telegramFileCols = `id, content_id, item_type, item_id, video_id, title, category, season, episode, poster, source, status, error,
		size_bytes, message_id, width, height, duration, created_by, created_at, updated_at, parts`
)

// TelegramFile is a video archived (or queued) in the Telegram channel.
type TelegramFile struct {
	ID        int64     `json:"id"`
	ContentID string    `json:"contentId"`
	ItemType  string    `json:"type"`
	ItemID    string    `json:"itemId"`
	VideoID   string    `json:"videoId"`
	Title     string    `json:"title"`
	Category  string    `json:"category"`
	Season    int       `json:"season,omitempty"`
	Episode   int       `json:"episode,omitempty"`
	Poster    string    `json:"poster,omitempty"`
	Source    string    `json:"-"` // the stream (JSON) it is sent from
	Status    string    `json:"status"`
	Error     string    `json:"error,omitempty"`
	SizeBytes int64     `json:"sizeBytes"`
	MessageID int64     `json:"messageId,omitempty"`
	Width     int       `json:"width,omitempty"`
	Height    int       `json:"height,omitempty"`
	Duration  int       `json:"duration,omitempty"`
	CreatedBy string    `json:"createdBy,omitempty"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
	// Parts of a video bigger than the Telegram limit, in order (empty: one
	// message, MessageID with SizeBytes). MessageID is then the first part.
	Parts []TelegramPart `json:"parts,omitempty"`
}

// TelegramPart is one message of a video sent in parts.
type TelegramPart struct {
	MessageID int64 `json:"messageId"`
	Size      int64 `json:"size"`
	// Duration (seconds) of a part that is a video of its own, cut by time.
	// Zero in the old parts (up to v0.14), which were pieces of one MP4.
	Duration float64 `json:"duration,omitempty"`
}

// Joined reports a video in parts that are videos of their own: each one
// plays in the Telegram app, and the app plays them joined.
func (f *TelegramFile) Joined() bool {
	return len(f.Parts) > 1 && f.Parts[0].Duration > 0
}

// LegacyParts reports a video sent in the old parts: pieces of one MP4 (only
// the first played in the Telegram app; the others were loose files).
func (f *TelegramFile) LegacyParts() bool {
	return len(f.Parts) > 1 && f.Parts[0].Duration <= 0
}

// Pieces lists the messages of the video in order (one when not split).
func (f *TelegramFile) Pieces() []TelegramPart {
	if len(f.Parts) > 0 {
		return f.Parts
	}
	if f.MessageID <= 0 {
		return nil
	}
	return []TelegramPart{{MessageID: f.MessageID, Size: f.SizeBytes}}
}

func scanTelegramFile(row interface{ Scan(...any) error }) (*TelegramFile, error) {
	var f TelegramFile
	var c, u int64
	var parts string
	err := row.Scan(&f.ID, &f.ContentID, &f.ItemType, &f.ItemID, &f.VideoID, &f.Title, &f.Category, &f.Season, &f.Episode, &f.Poster, &f.Source,
		&f.Status, &f.Error, &f.SizeBytes, &f.MessageID, &f.Width, &f.Height, &f.Duration, &f.CreatedBy, &c, &u, &parts)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	f.CreatedAt, f.UpdatedAt = msToTime(c), msToTime(u)
	if parts != "" {
		_ = json.Unmarshal([]byte(parts), &f.Parts)
	}
	return &f, nil
}

// QueueTelegramFile adds a video to the queue. When the content is already
// there, it is queued again with the new source unless it is archived or
// being sent (then the existing row is returned and queued is false).
func (s *Store) QueueTelegramFile(ctx context.Context, f *TelegramFile) (*TelegramFile, bool, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, false, err
	}
	defer tx.Rollback()
	old, err := scanTelegramFile(tx.QueryRowContext(ctx, `SELECT `+telegramFileCols+` FROM telegram_files WHERE content_id = ?`, f.ContentID))
	now := nowMs()
	switch {
	case errors.Is(err, ErrNotFound):
		res, err := tx.ExecContext(ctx, `INSERT INTO telegram_files (content_id, item_type, item_id, video_id, title, category, season, episode, poster, source, status, created_by, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			f.ContentID, f.ItemType, f.ItemID, f.VideoID, f.Title, f.Category, f.Season, f.Episode, f.Poster, f.Source, TelegramPending, f.CreatedBy, now, now)
		if err != nil {
			return nil, false, err
		}
		id, _ := res.LastInsertId()
		if err := tx.Commit(); err != nil {
			return nil, false, err
		}
		got, err := s.GetTelegramFile(ctx, id)
		return got, err == nil, err
	case err != nil:
		return nil, false, err
	case old.Status == TelegramDone || old.Status == TelegramSending || old.Status == TelegramPending:
		return old, false, nil
	}
	if _, err := tx.ExecContext(ctx, `UPDATE telegram_files SET source = ?, title = ?, category = ?, poster = ?, status = ?, error = '', updated_at = ? WHERE id = ?`,
		f.Source, f.Title, f.Category, f.Poster, TelegramPending, now, old.ID); err != nil {
		return nil, false, err
	}
	if err := tx.Commit(); err != nil {
		return nil, false, err
	}
	got, err := s.GetTelegramFile(ctx, old.ID)
	return got, err == nil, err
}

// HasTelegramFile reports whether a video already has a row (any status).
func (s *Store) HasTelegramFile(ctx context.Context, contentID string) bool {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT 1 FROM telegram_files WHERE content_id = ? LIMIT 1`, contentID).Scan(&n)
	return err == nil
}

// GetTelegramFile loads one row.
func (s *Store) GetTelegramFile(ctx context.Context, id int64) (*TelegramFile, error) {
	return scanTelegramFile(s.db.QueryRowContext(ctx, `SELECT `+telegramFileCols+` FROM telegram_files WHERE id = ?`, id))
}

// ArchivedFor returns the archived copy of a video (ErrNotFound when none).
func (s *Store) ArchivedFor(ctx context.Context, itemType, videoID string) (*TelegramFile, error) {
	return scanTelegramFile(s.db.QueryRowContext(ctx, `SELECT `+telegramFileCols+` FROM telegram_files
		WHERE item_type = ? AND video_id = ? AND status = ? AND message_id > 0 ORDER BY updated_at DESC LIMIT 1`, itemType, videoID, TelegramDone))
}

// ListTelegramFiles returns rows with one of the statuses, most recently changed first.
func (s *Store) ListTelegramFiles(ctx context.Context, statuses []string, limit, offset int) ([]TelegramFile, error) {
	q := `SELECT ` + telegramFileCols + ` FROM telegram_files`
	args := []any{}
	if len(statuses) > 0 {
		q += ` WHERE status IN (` + placeholders(len(statuses)) + `)`
		for _, st := range statuses {
			args = append(args, st)
		}
	}
	q += ` ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`
	args = append(args, clampLimit(limit, 100, 1000), max(offset, 0))
	return s.queryTelegramFiles(ctx, q, args...)
}

// TelegramCategories lists the categories with archived videos.
func (s *Store) TelegramCategories(ctx context.Context) ([]string, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT DISTINCT category FROM telegram_files WHERE status = ? AND message_id > 0 ORDER BY category`, TelegramDone)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var c string
		if err := rows.Scan(&c); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// TelegramInCategory pages the archived videos of a category by title.
func (s *Store) TelegramInCategory(ctx context.Context, category string, limit, offset int) ([]TelegramFile, int, error) {
	var total int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM telegram_files WHERE status = ? AND message_id > 0 AND category = ?`, TelegramDone, category).Scan(&total); err != nil {
		return nil, 0, err
	}
	list, err := s.queryTelegramFiles(ctx, `SELECT `+telegramFileCols+` FROM telegram_files WHERE status = ? AND message_id > 0 AND category = ?
		ORDER BY title, season, episode LIMIT ? OFFSET ?`, TelegramDone, category, limit, offset)
	return list, total, err
}

func (s *Store) queryTelegramFiles(ctx context.Context, q string, args ...any) ([]TelegramFile, error) {
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []TelegramFile{}
	for rows.Next() {
		f, err := scanTelegramFile(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *f)
	}
	return out, rows.Err()
}

// TelegramCounts sums the archive by status, plus the bytes in the channel.
func (s *Store) TelegramCounts(ctx context.Context) (map[string]int, int64, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT status, COUNT(1) FROM telegram_files GROUP BY status`)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var st string
		var n int
		if err := rows.Scan(&st, &n); err != nil {
			return nil, 0, err
		}
		out[st] = n
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	var bytes int64
	err = s.db.QueryRowContext(ctx, `SELECT COALESCE(SUM(size_bytes), 0) FROM telegram_files WHERE status = ?`, TelegramDone).Scan(&bytes)
	return out, bytes, err
}

// ClaimNextTelegramFile marks the oldest pending row as being sent.
func (s *Store) ClaimNextTelegramFile(ctx context.Context) (*TelegramFile, error) {
	var id int64
	err := s.db.QueryRowContext(ctx, `SELECT id FROM telegram_files WHERE status = ? ORDER BY created_at, id LIMIT 1`, TelegramPending).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	res, err := s.db.ExecContext(ctx, `UPDATE telegram_files SET status = ?, error = '', updated_at = ? WHERE id = ? AND status = ?`, TelegramSending, nowMs(), id, TelegramPending)
	if err := affected(res, err); err != nil {
		return nil, err
	}
	return s.GetTelegramFile(ctx, id)
}

// RequeueLegacyTelegramParts queues again the videos archived in the old
// parts (pieces of one MP4, before parts became videos of their own), so they
// are redone; it returns how many.
func (s *Store) RequeueLegacyTelegramParts(ctx context.Context) (int64, error) {
	res, err := s.db.ExecContext(ctx, `UPDATE telegram_files SET status = ?, error = ?, updated_at = ?
		WHERE status = ? AND parts != '' AND parts NOT LIKE '%"duration"%'`,
		TelegramPending, "Refazendo em partes que tocam no Telegram.", nowMs(), TelegramDone)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// ResetSendingTelegramFiles puts rows left "sending" (a restart mid-upload)
// back in the queue.
func (s *Store) ResetSendingTelegramFiles(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, `UPDATE telegram_files SET status = ?, updated_at = ? WHERE status = ?`, TelegramPending, nowMs(), TelegramSending)
	return err
}

// FinishTelegramFile records a successful upload: the messages of the video
// in order (more than one when it went in parts).
func (s *Store) FinishTelegramFile(ctx context.Context, id int64, parts []TelegramPart, width, height, duration int) error {
	if len(parts) == 0 {
		return errors.New("upload without messages")
	}
	var size int64
	for _, p := range parts {
		size += p.Size
	}
	list := ""
	if len(parts) > 1 {
		b, _ := json.Marshal(parts)
		list = string(b)
	}
	res, err := s.db.ExecContext(ctx, `UPDATE telegram_files SET status = ?, error = '', message_id = ?, size_bytes = ?, parts = ?, width = ?, height = ?, duration = ?, updated_at = ? WHERE id = ?`,
		TelegramDone, parts[0].MessageID, size, list, width, height, duration, nowMs(), id)
	return affected(res, err)
}

// SetTelegramFileStatus changes the status (and the error text).
func (s *Store) SetTelegramFileStatus(ctx context.Context, id int64, status, errText string) error {
	if len(errText) > 1000 {
		errText = errText[:1000]
	}
	res, err := s.db.ExecContext(ctx, `UPDATE telegram_files SET status = ?, error = ?, updated_at = ? WHERE id = ?`, status, errText, nowMs(), id)
	return affected(res, err)
}

// SetTelegramFileSize records the size before the upload starts.
func (s *Store) SetTelegramFileSize(ctx context.Context, id, size int64) error {
	_, err := s.db.ExecContext(ctx, `UPDATE telegram_files SET size_bytes = ?, updated_at = ? WHERE id = ?`, size, nowMs(), id)
	return err
}

// DeleteTelegramFile removes a row.
func (s *Store) DeleteTelegramFile(ctx context.Context, id int64) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM telegram_files WHERE id = ?`, id)
	return affected(res, err)
}

func placeholders(n int) string {
	if n <= 0 {
		return ""
	}
	b := make([]byte, 0, n*2)
	for i := 0; i < n; i++ {
		if i > 0 {
			b = append(b, ',')
		}
		b = append(b, '?')
	}
	return string(b)
}
