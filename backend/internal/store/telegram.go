package store

import (
	"cmp"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"
)

// Telegram archive statuses.
const (
	TelegramPending  = "pendente"
	TelegramSending  = "enviando"
	TelegramDone     = "concluido"
	TelegramFailed   = "falhou"
	telegramFileCols = `id, content_id, item_type, item_id, video_id, title, category, season, episode, poster, source, status, error,
		size_bytes, message_id, width, height, duration, created_by, created_at, updated_at, parts, audio, all_audio, original, tries`
)

// AudioOriginal stands for the title's own audio in TelegramFile.Audio when
// the file does not say which language it is.
const AudioOriginal = "original"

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
	// Audio languages of the tracks, in order: "pt", "en"... or AudioOriginal.
	// Empty in the videos sent before it was kept (one track, language unknown).
	Audio []string `json:"audio,omitempty"`
	// AllAudio: it has the dub and the original audio its source had. The old
	// ones only have the first track.
	AllAudio bool `json:"-"`
	// Original language of the title (ISO 639-1), when it is known.
	Original string `json:"original,omitempty"`
	// Tries is how many times in a row it could not be sent.
	Tries int `json:"-"`
}

// AudioTrack is the audio track that plays a version of the title: "pt-BR"
// (dubbed), "original" or another language ("es"...). -1: it has none.
func (f *TelegramFile) AudioTrack(version string) int {
	want := version
	switch version {
	case "pt-BR":
		want = "pt"
	case AudioOriginal:
		if i := slices.Index(f.Audio, AudioOriginal); i >= 0 {
			return i
		}
		if want = f.Original; want == "" {
			// Not known: English, or whatever is not the dub.
			if i := slices.Index(f.Audio, "en"); i >= 0 {
				return i
			}
			return slices.IndexFunc(f.Audio, func(l string) bool { return l != "pt" })
		}
	}
	return slices.Index(f.Audio, want)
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
	var parts, audio string
	err := row.Scan(&f.ID, &f.ContentID, &f.ItemType, &f.ItemID, &f.VideoID, &f.Title, &f.Category, &f.Season, &f.Episode, &f.Poster, &f.Source,
		&f.Status, &f.Error, &f.SizeBytes, &f.MessageID, &f.Width, &f.Height, &f.Duration, &f.CreatedBy, &c, &u, &parts, &audio, &f.AllAudio, &f.Original, &f.Tries)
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
	if audio != "" {
		f.Audio = strings.Split(audio, ",")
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
		res, err := tx.ExecContext(ctx, `INSERT INTO telegram_files (content_id, item_type, item_id, video_id, title, category, season, episode, poster, source, status, created_by, created_at, updated_at, original)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			f.ContentID, f.ItemType, f.ItemID, f.VideoID, f.Title, f.Category, f.Season, f.Episode, f.Poster, f.Source, TelegramPending, f.CreatedBy, now, now, f.Original)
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
	if _, err := tx.ExecContext(ctx, `UPDATE telegram_files SET source = ?, title = ?, category = ?, poster = ?, original = ?, status = ?, error = '', updated_at = ? WHERE id = ?`,
		f.Source, f.Title, f.Category, f.Poster, cmp.Or(f.Original, old.Original), TelegramPending, now, old.ID); err != nil {
		return nil, false, err
	}
	if err := tx.Commit(); err != nil {
		return nil, false, err
	}
	got, err := s.GetTelegramFile(ctx, old.ID)
	return got, err == nil, err
}

// GetTelegramFile loads one row.
func (s *Store) GetTelegramFile(ctx context.Context, id int64) (*TelegramFile, error) {
	return scanTelegramFile(s.ro.QueryRowContext(ctx, `SELECT `+telegramFileCols+` FROM telegram_files WHERE id = ?`, id))
}

// TelegramCopies returns the rows of a video, whatever their status, the best
// picture first: a title may have a dubbed copy and one in the original audio.
func (s *Store) TelegramCopies(ctx context.Context, itemType, videoID string) ([]TelegramFile, error) {
	return s.queryTelegramFiles(ctx, `SELECT `+telegramFileCols+` FROM telegram_files
		WHERE item_type = ? AND video_id = ? ORDER BY height DESC, updated_at DESC, id DESC LIMIT 20`, itemType, videoID)
}

// TelegramWithoutAudio returns the archived videos whose audio language is not
// known, most recent first, and was looked for less than tries times.
func (s *Store) TelegramWithoutAudio(ctx context.Context, tries int) ([]TelegramFile, error) {
	return s.queryTelegramFiles(ctx, `SELECT `+telegramFileCols+` FROM telegram_files
		WHERE status = ? AND message_id > 0 AND audio = '' AND tries < ? ORDER BY updated_at DESC, id DESC`, TelegramDone, tries)
}

// SetTelegramAudio records the audio languages of an archived video, or one
// more try when they could not be found (none). Its place in the lists stays.
func (s *Store) SetTelegramAudio(ctx context.Context, id int64, audio []string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE telegram_files SET audio = ?, tries = CASE WHEN ? = '' THEN tries + 1 ELSE 0 END WHERE id = ?`,
		strings.Join(audio, ","), strings.Join(audio, ","), id)
	return err
}

// TelegramDuplicates returns the archived videos of the titles that have more
// than one copy, the copies of a title together.
func (s *Store) TelegramDuplicates(ctx context.Context) ([]TelegramFile, error) {
	return s.queryTelegramFiles(ctx, `SELECT `+telegramFileCols+` FROM telegram_files WHERE status = ? AND message_id > 0
		AND (item_type, video_id) IN (SELECT item_type, video_id FROM telegram_files WHERE status = ? AND message_id > 0 GROUP BY item_type, video_id HAVING COUNT(1) > 1)
		ORDER BY item_type, video_id, id`, TelegramDone, TelegramDone)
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
	rows, err := s.ro.QueryContext(ctx, `SELECT DISTINCT category FROM telegram_files WHERE status = ? AND message_id > 0 ORDER BY category`, TelegramDone)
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
	if err := s.ro.QueryRowContext(ctx, `SELECT COUNT(1) FROM telegram_files WHERE status = ? AND message_id > 0 AND category = ?`, TelegramDone, category).Scan(&total); err != nil {
		return nil, 0, err
	}
	list, err := s.queryTelegramFiles(ctx, `SELECT `+telegramFileCols+` FROM telegram_files WHERE status = ? AND message_id > 0 AND category = ?
		ORDER BY title, season, episode LIMIT ? OFFSET ?`, TelegramDone, category, limit, offset)
	return list, total, err
}

func (s *Store) queryTelegramFiles(ctx context.Context, q string, args ...any) ([]TelegramFile, error) {
	rows, err := s.ro.QueryContext(ctx, q, args...)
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
	rows, err := s.ro.QueryContext(ctx, `SELECT status, COUNT(1) FROM telegram_files GROUP BY status`)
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
	err = s.ro.QueryRowContext(ctx, `SELECT COALESCE(SUM(size_bytes), 0) FROM telegram_files WHERE status = ?`, TelegramDone).Scan(&bytes)
	return out, bytes, err
}

// ClaimNextTelegramFile marks the oldest pending row as being sent.
func (s *Store) ClaimNextTelegramFile(ctx context.Context) (*TelegramFile, error) {
	var id int64
	err := s.ro.QueryRowContext(ctx, `SELECT id FROM telegram_files WHERE status = ? ORDER BY created_at, id LIMIT 1`, TelegramPending).Scan(&id)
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

// TelegramUpload is a video that was sent: its messages in order (more than
// one when it went in parts) and what is in it.
type TelegramUpload struct {
	Parts    []TelegramPart
	Audio    []string // see TelegramFile
	AllAudio bool
	Width    int
	Height   int
	Duration int
}

// FinishTelegramFile records a successful upload.
func (s *Store) FinishTelegramFile(ctx context.Context, id int64, u TelegramUpload) error {
	if len(u.Parts) == 0 {
		return errors.New("upload without messages")
	}
	var size int64
	for _, p := range u.Parts {
		size += p.Size
	}
	list := ""
	if len(u.Parts) > 1 {
		b, _ := json.Marshal(u.Parts)
		list = string(b)
	}
	res, err := s.db.ExecContext(ctx, `UPDATE telegram_files SET status = ?, error = '', message_id = ?, size_bytes = ?, parts = ?, audio = ?, all_audio = ?, width = ?, height = ?, duration = ?, tries = 0, updated_at = ? WHERE id = ?`,
		TelegramDone, u.Parts[0].MessageID, size, list, strings.Join(u.Audio, ","), u.AllAudio, u.Width, u.Height, u.Duration, nowMs(), id)
	return affected(res, err)
}

// ReplaceTelegramFile removes the row of a copy that id made useless and, when
// that was the first copy of the title, gives id its content id and name.
func (s *Store) ReplaceTelegramFile(ctx context.Context, id int64, old *TelegramFile) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `DELETE FROM telegram_files WHERE id = ?`, old.ID); err != nil {
		return err
	}
	if old.ContentID == old.ItemType+":"+old.VideoID {
		if _, err := tx.ExecContext(ctx, `UPDATE telegram_files SET content_id = ?, title = ? WHERE id = ?`, old.ContentID, old.Title, id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// RetryTelegramFile puts a row back in the queue, as if never tried.
func (s *Store) RetryTelegramFile(ctx context.Context, id int64) error {
	res, err := s.db.ExecContext(ctx, `UPDATE telegram_files SET status = ?, error = '', tries = 0, updated_at = ? WHERE id = ?`, TelegramPending, nowMs(), id)
	return affected(res, err)
}

// FailTelegramFile records an upload that could not be done.
func (s *Store) FailTelegramFile(ctx context.Context, id int64, errText string) error {
	if err := s.SetTelegramFileStatus(ctx, id, TelegramFailed, errText); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, `UPDATE telegram_files SET tries = tries + 1 WHERE id = ?`, id)
	return err
}

// LostTelegramFile puts back in the queue a video whose messages are gone from
// the channel: until it is there again, there is nothing to play.
func (s *Store) LostTelegramFile(ctx context.Context, id int64, note string) error {
	res, err := s.db.ExecContext(ctx, `UPDATE telegram_files SET status = ?, error = ?, message_id = 0, size_bytes = 0, parts = '', updated_at = ? WHERE id = ?`,
		TelegramPending, note, nowMs(), id)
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
