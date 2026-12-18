package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
)

// Chat senders.
const (
	ChatFromUser    = "user"
	ChatFromSupport = "support"
	ChatFromSystem  = "system"
)

// ChatAttachment describes a file sent in the chat (without its bytes).
type ChatAttachment struct {
	ID         int64  `json:"id"`
	Mime       string `json:"mime"`
	Name       string `json:"name"`
	Size       int64  `json:"size"`
	DurationMs int64  `json:"durationMs"`
	Width      int    `json:"width"`
	Height     int    `json:"height"`

	UserID     string `json:"-"`
	UploadedBy string `json:"-"`
	Used       bool   `json:"-"`
}

// ChatMessage is one message of a conversation.
type ChatMessage struct {
	ID         int64           `json:"id"`
	UserID     string          `json:"userId"`
	From       string          `json:"from"`
	Text       string          `json:"text"`
	Attachment *ChatAttachment `json:"attachment"`
	LocalID    string          `json:"localId,omitempty"`
	Deleted    bool            `json:"deleted"`
	CreatedAt  int64           `json:"createdAt"`

	AuthorID string `json:"-"`
}

// ChatConversation holds the read pointers of a conversation.
type ChatConversation struct {
	UserID         string
	LastAt         int64
	ReadUserUntil  int64
	ReadAdminUntil int64
}

// ChatInboxItem is a row of the support inbox.
type ChatInboxItem struct {
	UserID        string `json:"userId"`
	Name          string `json:"name"`
	Email         string `json:"email"`
	LastAt        int64  `json:"lastAt"`
	Preview       string `json:"preview"`
	LastFrom      string `json:"lastFrom"`
	LastID        int64  `json:"lastId"`
	Unread        int    `json:"unread"`
	ReadUserUntil int64  `json:"readByUserUntil"`
	Online        bool   `json:"online"`
}

// Preview is the one-line summary of a message shown in lists.
func (m *ChatMessage) Preview() string {
	if m == nil {
		return ""
	}
	if m.Deleted {
		return "Mensagem apagada"
	}
	if m.Text != "" {
		r := []rune(m.Text)
		if len(r) > 140 {
			r = r[:140]
		}
		return string(r)
	}
	a := m.Attachment
	if a == nil {
		return ""
	}
	switch {
	case strings.HasPrefix(a.Mime, "image/"):
		return "📷 Foto"
	case strings.HasPrefix(a.Mime, "audio/"):
		s := (a.DurationMs + 500) / 1000
		if s > 0 {
			return fmt.Sprintf("🎤 Áudio (%d:%02d)", s/60, s%60)
		}
		return "🎤 Áudio"
	case strings.HasPrefix(a.Mime, "video/"):
		return "🎬 Vídeo"
	}
	return "📎 " + a.Name
}

const chatMessageCols = `m.id, m.user_id, m.sender, m.text, m.author_id, m.local_id, m.deleted, m.created_at,
	a.id, a.mime, a.name, a.size, a.duration_ms, a.width, a.height`

const chatMessageFrom = ` FROM chat_messages m LEFT JOIN chat_attachments a ON a.id = m.attachment_id`

func scanChatMessage(sc interface{ Scan(...any) error }) (*ChatMessage, error) {
	var m ChatMessage
	var deleted int
	var aid sql.NullInt64
	var mime, name sql.NullString
	var size, dur, w, h sql.NullInt64
	if err := sc.Scan(&m.ID, &m.UserID, &m.From, &m.Text, &m.AuthorID, &m.LocalID, &deleted, &m.CreatedAt,
		&aid, &mime, &name, &size, &dur, &w, &h); err != nil {
		return nil, err
	}
	m.Deleted = deleted != 0
	if aid.Valid && !m.Deleted {
		m.Attachment = &ChatAttachment{ID: aid.Int64, Mime: mime.String, Name: name.String, Size: size.Int64,
			DurationMs: dur.Int64, Width: int(w.Int64), Height: int(h.Int64)}
	}
	return &m, nil
}

func (s *Store) queryChatMessages(ctx context.Context, q string, args ...any) ([]ChatMessage, error) {
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ChatMessage{}
	for rows.Next() {
		m, err := scanChatMessage(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *m)
	}
	return out, rows.Err()
}

// GetChatMessage returns one message.
func (s *Store) GetChatMessage(ctx context.Context, id int64) (*ChatMessage, error) {
	m, err := scanChatMessage(s.db.QueryRowContext(ctx, `SELECT `+chatMessageCols+chatMessageFrom+` WHERE m.id = ?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return m, err
}

// ChatMessageByLocalID finds a message already sent with the client's id
// (a retry after the network dropped mid-request).
func (s *Store) ChatMessageByLocalID(ctx context.Context, userID, localID string) (*ChatMessage, error) {
	if localID == "" {
		return nil, ErrNotFound
	}
	m, err := scanChatMessage(s.db.QueryRowContext(ctx,
		`SELECT `+chatMessageCols+chatMessageFrom+` WHERE m.user_id = ? AND m.local_id = ?`, userID, localID))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return m, err
}

// ListChatMessages returns a page of messages in sending order. With after,
// the messages newer than that id (up to 200); otherwise the latest limit
// messages older than before (0 = from the end) and whether there are more.
func (s *Store) ListChatMessages(ctx context.Context, userID string, before, after int64, limit int) ([]ChatMessage, bool, error) {
	if after > 0 {
		out, err := s.queryChatMessages(ctx, `SELECT `+chatMessageCols+chatMessageFrom+
			` WHERE m.user_id = ? AND m.id > ? ORDER BY m.id LIMIT 200`, userID, after)
		return out, false, err
	}
	if limit < 1 {
		limit = 1
	} else if limit > 100 {
		limit = 100
	}
	q := `SELECT ` + chatMessageCols + chatMessageFrom + ` WHERE m.user_id = ?`
	args := []any{userID}
	if before > 0 {
		q += ` AND m.id < ?`
		args = append(args, before)
	}
	q += ` ORDER BY m.id DESC LIMIT ?`
	args = append(args, limit+1)
	out, err := s.queryChatMessages(ctx, q, args...)
	if err != nil {
		return nil, false, err
	}
	more := len(out) > limit
	if more {
		out = out[:limit]
	}
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	return out, more, nil
}

// GetChatConversation returns the read pointers (zero values when the user
// never wrote).
func (s *Store) GetChatConversation(ctx context.Context, userID string) (ChatConversation, error) {
	c := ChatConversation{UserID: userID}
	err := s.db.QueryRowContext(ctx, `SELECT last_at, read_user_until, read_admin_until FROM chat_conversations WHERE user_id = ?`, userID).
		Scan(&c.LastAt, &c.ReadUserUntil, &c.ReadAdminUntil)
	if errors.Is(err, sql.ErrNoRows) {
		return c, nil
	}
	return c, err
}

// ChatUnreadForUser counts the support and system messages the user has not seen.
func (s *Store) ChatUnreadForUser(ctx context.Context, userID string) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM chat_messages m
		LEFT JOIN chat_conversations c ON c.user_id = m.user_id
		WHERE m.user_id = ? AND m.sender <> 'user' AND m.deleted = 0 AND m.id > COALESCE(c.read_user_until, 0)`, userID).Scan(&n)
	return n, err
}

// ChatUnreadForSupport counts the user messages the support has not read, over
// every conversation.
func (s *Store) ChatUnreadForSupport(ctx context.Context) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM chat_messages m
		JOIN chat_conversations c ON c.user_id = m.user_id
		WHERE m.sender = 'user' AND m.deleted = 0 AND m.id > c.read_admin_until`).Scan(&n)
	return n, err
}

// ChatSentRecently counts the messages a user sent since the given time.
func (s *Store) ChatSentRecently(ctx context.Context, userID string, sinceMs int64) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM chat_messages WHERE user_id = ? AND sender = 'user' AND created_at > ?`,
		userID, sinceMs).Scan(&n)
	return n, err
}

// ChatUploadsSince counts the files a user uploaded since the given time.
func (s *Store) ChatUploadsSince(ctx context.Context, userID string, sinceMs int64) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM chat_attachments WHERE user_id = ? AND uploaded_by = 'user' AND created_at > ?`,
		userID, sinceMs).Scan(&n)
	return n, err
}

// AddChatAttachment stores an uploaded file and purges the uploads that were
// never sent.
func (s *Store) AddChatAttachment(ctx context.Context, a *ChatAttachment, data []byte) error {
	now := nowMs()
	if _, err := s.db.ExecContext(ctx, `DELETE FROM chat_attachments WHERE used = 0 AND created_at < ?`, now-86_400_000); err != nil {
		return err
	}
	a.Size = int64(len(data))
	res, err := s.db.ExecContext(ctx, `INSERT INTO chat_attachments (user_id, data, mime, name, size, duration_ms, width, height, uploaded_by, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, a.UserID, data, a.Mime, a.Name, a.Size, a.DurationMs, a.Width, a.Height, a.UploadedBy, now)
	if err != nil {
		return err
	}
	a.ID, err = res.LastInsertId()
	return err
}

// GetChatAttachment returns the file metadata and, with withData, its bytes.
func (s *Store) GetChatAttachment(ctx context.Context, id int64, withData bool) (*ChatAttachment, []byte, error) {
	var a ChatAttachment
	var used int
	var data []byte
	cols := `id, user_id, mime, name, size, duration_ms, width, height, uploaded_by, used`
	dest := []any{&a.ID, &a.UserID, &a.Mime, &a.Name, &a.Size, &a.DurationMs, &a.Width, &a.Height, &a.UploadedBy, &used}
	if withData {
		cols += `, data`
		dest = append(dest, &data)
	}
	err := s.db.QueryRowContext(ctx, `SELECT `+cols+` FROM chat_attachments WHERE id = ?`, id).Scan(dest...)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, ErrNotFound
	}
	if err != nil {
		return nil, nil, err
	}
	a.Used = used != 0
	return &a, data, nil
}

// AddChatMessage records a message, marks the attachment as used, and moves
// the sender's read pointer (whoever answers has seen everything so far).
func (s *Store) AddChatMessage(ctx context.Context, m *ChatMessage, attachmentID int64) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := nowMs()
	if _, err := tx.ExecContext(ctx, `INSERT INTO chat_conversations (user_id, last_at) VALUES (?, ?)
		ON CONFLICT (user_id) DO UPDATE SET last_at = excluded.last_at`, m.UserID, now); err != nil {
		return err
	}
	var aid any
	if attachmentID > 0 {
		res, err := tx.ExecContext(ctx, `UPDATE chat_attachments SET used = 1 WHERE id = ? AND user_id = ? AND used = 0`, attachmentID, m.UserID)
		if err := affected(res, err); err != nil {
			return err
		}
		aid = attachmentID
	}
	res, err := tx.ExecContext(ctx, `INSERT INTO chat_messages (user_id, sender, text, attachment_id, author_id, local_id, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)`, m.UserID, m.From, m.Text, aid, m.AuthorID, m.LocalID, now)
	if isUniqueErr(err) {
		return ErrConflict
	}
	if err != nil {
		return err
	}
	if m.ID, err = res.LastInsertId(); err != nil {
		return err
	}
	switch m.From {
	case ChatFromUser:
		_, err = tx.ExecContext(ctx, `UPDATE chat_conversations SET read_user_until = ? WHERE user_id = ?`, m.ID, m.UserID)
	case ChatFromSupport:
		_, err = tx.ExecContext(ctx, `UPDATE chat_conversations SET read_admin_until = ? WHERE user_id = ?`, m.ID, m.UserID)
	}
	if err != nil {
		return err
	}
	m.CreatedAt = now
	return tx.Commit()
}

// MarkChatRead moves a read pointer forward (never back, never past the last
// message). side is ChatFromUser or ChatFromSupport. until <= 0 means "all".
// It returns the pointer and whether it moved.
func (s *Store) MarkChatRead(ctx context.Context, userID, side string, until int64) (int64, bool, error) {
	col := "read_user_until"
	if side == ChatFromSupport {
		col = "read_admin_until"
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, false, err
	}
	defer tx.Rollback()
	var last sql.NullInt64
	if err := tx.QueryRowContext(ctx, `SELECT MAX(id) FROM chat_messages WHERE user_id = ?`, userID).Scan(&last); err != nil {
		return 0, false, err
	}
	if !last.Valid {
		return 0, false, nil
	}
	if until <= 0 || until > last.Int64 {
		until = last.Int64
	}
	var cur int64
	err = tx.QueryRowContext(ctx, `SELECT `+col+` FROM chat_conversations WHERE user_id = ?`, userID).Scan(&cur)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, err
	}
	if until <= cur {
		return cur, false, nil
	}
	if _, err := tx.ExecContext(ctx, `UPDATE chat_conversations SET `+col+` = ? WHERE user_id = ?`, until, userID); err != nil {
		return 0, false, err
	}
	return until, true, tx.Commit()
}

// DeleteChatMessage blanks a message and removes its attachment.
func (s *Store) DeleteChatMessage(ctx context.Context, id int64) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var aid sql.NullInt64
	err = tx.QueryRowContext(ctx, `SELECT attachment_id FROM chat_messages WHERE id = ?`, id).Scan(&aid)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE chat_messages SET deleted = 1, text = '', attachment_id = NULL WHERE id = ?`, id); err != nil {
		return err
	}
	if aid.Valid {
		if _, err := tx.ExecContext(ctx, `DELETE FROM chat_attachments WHERE id = ?`, aid.Int64); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// ChatInbox lists the conversations (newest first) with their last message and
// unread count, optionally filtered by name or email.
func (s *Store) ChatInbox(ctx context.Context, query string, limit int) ([]ChatInboxItem, error) {
	q := `SELECT c.user_id, u.name, u.email, c.last_at, c.read_user_until,
		(SELECT COUNT(1) FROM chat_messages x WHERE x.user_id = c.user_id AND x.sender = 'user' AND x.deleted = 0 AND x.id > c.read_admin_until),
		(SELECT MAX(id) FROM chat_messages x WHERE x.user_id = c.user_id)
		FROM chat_conversations c JOIN users u ON u.id = c.user_id WHERE c.last_at > 0`
	var args []any
	if t := strings.TrimSpace(strings.ToLower(query)); t != "" {
		t = "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(t) + "%"
		q += ` AND (LOWER(u.name) LIKE ? ESCAPE '\' OR LOWER(u.email) LIKE ? ESCAPE '\')`
		args = append(args, t, t)
	}
	q += ` ORDER BY c.last_at DESC LIMIT ?`
	args = append(args, limit)
	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	out := []ChatInboxItem{}
	var lastIDs []int64
	for rows.Next() {
		var it ChatInboxItem
		var last sql.NullInt64
		if err := rows.Scan(&it.UserID, &it.Name, &it.Email, &it.LastAt, &it.ReadUserUntil, &it.Unread, &last); err != nil {
			rows.Close()
			return nil, err
		}
		it.LastID = last.Int64
		out = append(out, it)
		lastIDs = append(lastIDs, last.Int64)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i, id := range lastIDs {
		if id == 0 {
			continue
		}
		m, err := s.GetChatMessage(ctx, id)
		if err != nil {
			continue
		}
		out[i].Preview, out[i].LastFrom = m.Preview(), m.From
	}
	return out, nil
}
