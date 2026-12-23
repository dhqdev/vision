package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

// Painel do super admin: acessos, sessões, reprodução e erros.

// LoginEvent is one attempt to sign in.
type LoginEvent struct {
	ID        int64     `json:"id"`
	UserID    string    `json:"userId,omitempty"`
	Email     string    `json:"email"`
	Name      string    `json:"name,omitempty"`
	OK        bool      `json:"ok"`
	Reason    string    `json:"reason,omitempty"`
	IP        string    `json:"ip"`
	UserAgent string    `json:"userAgent"`
	CreatedAt time.Time `json:"createdAt"`
}

// RecordLogin stores a sign-in attempt.
func (s *Store) RecordLogin(ctx context.Context, e *LoginEvent) error {
	var uid any
	if e.UserID != "" {
		uid = e.UserID
	}
	ua := e.UserAgent
	if len(ua) > 255 {
		ua = ua[:255]
	}
	_, err := s.db.ExecContext(ctx, `INSERT INTO login_events (user_id, email, ok, reason, ip, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		uid, e.Email, boolInt(e.OK), e.Reason, e.IP, ua, nowMs())
	return err
}

// LoginFilter narrows ListLogins.
type LoginFilter struct {
	UserID     string
	OnlyFailed bool
	Query      string // e-mail or IP (contains)
	Since      time.Time
	Limit      int
}

// ListLogins returns sign-in attempts, newest first.
func (s *Store) ListLogins(ctx context.Context, f LoginFilter) ([]LoginEvent, error) {
	q := `SELECT l.id, COALESCE(l.user_id, ''), l.email, COALESCE(u.name, ''), l.ok, l.reason, l.ip, l.user_agent, l.created_at
		FROM login_events l LEFT JOIN users u ON u.id = l.user_id WHERE 1 = 1`
	args := []any{}
	if f.UserID != "" {
		q += ` AND l.user_id = ?`
		args = append(args, f.UserID)
	}
	if f.OnlyFailed {
		q += ` AND l.ok = 0`
	}
	if f.Query != "" {
		q += ` AND (l.email LIKE ? ESCAPE '\' OR l.ip LIKE ? ESCAPE '\')`
		like := "%" + escapeLike(f.Query) + "%"
		args = append(args, like, like)
	}
	if !f.Since.IsZero() {
		q += ` AND l.created_at >= ?`
		args = append(args, f.Since.UnixMilli())
	}
	q += ` ORDER BY l.created_at DESC, l.id DESC LIMIT ?`
	args = append(args, clampLimit(f.Limit, 100, 1000))
	rows, err := s.ro.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []LoginEvent{}
	for rows.Next() {
		var e LoginEvent
		var ok int
		var created int64
		if err := rows.Scan(&e.ID, &e.UserID, &e.Email, &e.Name, &ok, &e.Reason, &e.IP, &e.UserAgent, &created); err != nil {
			return nil, err
		}
		e.OK, e.CreatedAt = ok == 1, msToTime(created)
		out = append(out, e)
	}
	return out, rows.Err()
}

// CountLogins counts attempts since a moment.
func (s *Store) CountLogins(ctx context.Context, since time.Time, ok bool) (int, error) {
	var n int
	err := s.ro.QueryRowContext(ctx, `SELECT COUNT(1) FROM login_events WHERE created_at >= ? AND ok = ?`, since.UnixMilli(), boolInt(ok)).Scan(&n)
	return n, err
}

// Session is an active sign-in (one per device: the refresh token family).
type Session struct {
	ID         string    `json:"id"` // the family id
	UserID     string    `json:"userId"`
	Email      string    `json:"email"`
	Name       string    `json:"name"`
	UserAgent  string    `json:"userAgent"`
	IP         string    `json:"ip"`
	ByAdmin    bool      `json:"byAdmin"`
	StartedAt  time.Time `json:"startedAt"`
	LastUsedAt time.Time `json:"lastUsedAt"`
	ExpiresAt  time.Time `json:"expiresAt"`
}

// ListSessions returns the active sessions (of a user, or everyone), most
// recently used first.
func (s *Store) ListSessions(ctx context.Context, userID string, limit int) ([]Session, error) {
	q := `SELECT t.family, t.user_id, u.email, u.name, t.user_agent, t.ip, t.by_admin, t.created_at, t.expires_at,
			(SELECT MIN(o.created_at) FROM refresh_tokens o WHERE o.family = t.family)
		FROM refresh_tokens t JOIN users u ON u.id = t.user_id
		WHERE t.revoked_at IS NULL AND t.expires_at > ?`
	args := []any{nowMs()}
	if userID != "" {
		q += ` AND t.user_id = ?`
		args = append(args, userID)
	}
	q += ` ORDER BY t.created_at DESC LIMIT ?`
	args = append(args, clampLimit(limit, 200, 1000))
	rows, err := s.ro.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Session{}
	for rows.Next() {
		var x Session
		var byAdmin string
		var used, expires int64
		var started sql.NullInt64
		if err := rows.Scan(&x.ID, &x.UserID, &x.Email, &x.Name, &x.UserAgent, &x.IP, &byAdmin, &used, &expires, &started); err != nil {
			return nil, err
		}
		if x.ID == "" {
			continue
		}
		x.ByAdmin = byAdmin != ""
		x.LastUsedAt, x.ExpiresAt = msToTime(used), msToTime(expires)
		x.StartedAt = x.LastUsedAt
		if started.Valid {
			x.StartedAt = msToTime(started.Int64)
		}
		out = append(out, x)
	}
	return out, rows.Err()
}

// CountActiveSessions counts sessions used since a moment.
func (s *Store) CountActiveSessions(ctx context.Context, since time.Time) (int, error) {
	var n int
	err := s.ro.QueryRowContext(ctx, `SELECT COUNT(1) FROM refresh_tokens WHERE revoked_at IS NULL AND expires_at > ? AND created_at >= ?`,
		nowMs(), since.UnixMilli()).Scan(&n)
	return n, err
}

// RevokeSession ends one session (every token of its family). With userID,
// only a session of that user is ended.
func (s *Store) RevokeSession(ctx context.Context, family, userID string) error {
	q := `UPDATE refresh_tokens SET revoked_at = ? WHERE family = ? AND revoked_at IS NULL`
	args := []any{nowMs(), family}
	if userID != "" {
		q += ` AND user_id = ?`
		args = append(args, userID)
	}
	res, err := s.db.ExecContext(ctx, q, args...)
	return affected(res, err)
}

// Playback ---------------------------------------------------------------

// PlaybackBeat is what the player sends while something plays.
type PlaybackBeat struct {
	ID        string
	UserID    string
	ProfileID string
	ItemType  string
	ItemID    string
	VideoID   string
	Name      string
	Poster    string
	Source    string
	Device    string
	IP        string
	Position  int
	Duration  int
	Playing   bool
}

// Playback is a playback session as the panel shows it.
type Playback struct {
	ID         string    `json:"id"`
	UserID     string    `json:"userId"`
	Email      string    `json:"email"`
	UserName   string    `json:"userName"`
	ProfileID  string    `json:"profileId,omitempty"`
	ItemType   string    `json:"type"`
	ItemID     string    `json:"itemId"`
	VideoID    string    `json:"videoId,omitempty"`
	Name       string    `json:"name"`
	Poster     string    `json:"poster,omitempty"`
	Source     string    `json:"source,omitempty"`
	Device     string    `json:"device,omitempty"`
	IP         string    `json:"ip,omitempty"`
	Position   int       `json:"position"`
	Duration   int       `json:"duration"`
	Seconds    int       `json:"seconds"`
	StartedAt  time.Time `json:"startedAt"`
	LastSeenAt time.Time `json:"lastSeenAt"`
}

// maxBeatGap is the most a single heartbeat adds to the watched time (the
// player beats every ~30 s; a longer gap is a pause or a closed tab).
const maxBeatGap = 75 * time.Second

// Heartbeat records a beat; it returns the session's watched seconds.
func (s *Store) Heartbeat(ctx context.Context, b *PlaybackBeat) (int, error) {
	now := time.Now()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	var lastSeen int64
	var seconds int
	var owner string
	err = tx.QueryRowContext(ctx, `SELECT user_id, last_seen_at, seconds FROM playback_sessions WHERE id = ?`, b.ID).Scan(&owner, &lastSeen, &seconds)
	add := 0
	switch {
	case errors.Is(err, sql.ErrNoRows):
		if _, err := tx.ExecContext(ctx, `INSERT INTO playback_sessions (id, user_id, profile_id, item_type, item_id, video_id, name, poster, source, device, ip, position, duration, seconds, started_at, last_seen_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
			b.ID, b.UserID, b.ProfileID, b.ItemType, b.ItemID, b.VideoID, b.Name, b.Poster, b.Source, b.Device, b.IP, b.Position, b.Duration, now.UnixMilli(), now.UnixMilli()); err != nil {
			return 0, err
		}
	case err != nil:
		return 0, err
	default:
		if owner != b.UserID {
			return 0, ErrNotFound
		}
		if b.Playing {
			gap := now.Sub(time.UnixMilli(lastSeen))
			if gap > 0 && gap <= maxBeatGap {
				add = int(gap.Round(time.Second) / time.Second)
			}
		}
		seconds += add
		if _, err := tx.ExecContext(ctx, `UPDATE playback_sessions SET position = ?, duration = ?, seconds = ?, last_seen_at = ?, source = CASE WHEN ? <> '' THEN ? ELSE source END,
			name = CASE WHEN ? <> '' THEN ? ELSE name END, poster = CASE WHEN ? <> '' THEN ? ELSE poster END WHERE id = ?`,
			b.Position, b.Duration, seconds, now.UnixMilli(), b.Source, b.Source, b.Name, b.Name, b.Poster, b.Poster, b.ID); err != nil {
			return 0, err
		}
	}
	if add > 0 {
		if _, err := tx.ExecContext(ctx, `INSERT INTO playback_daily (user_id, day, seconds) VALUES (?, ?, ?)
			ON CONFLICT (user_id, day) DO UPDATE SET seconds = seconds + excluded.seconds`, b.UserID, now.UTC().Format("2006-01-02"), add); err != nil {
			return 0, err
		}
	}
	return seconds, tx.Commit()
}

// EndPlayback marks a playback session as finished (it leaves "watching now").
func (s *Store) EndPlayback(ctx context.Context, id, userID string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE playback_sessions SET last_seen_at = MIN(last_seen_at, ?) WHERE id = ? AND user_id = ?`,
		time.Now().Add(-maxBeatGap-time.Second).UnixMilli(), id, userID)
	return err
}

// PlaybackFilter narrows ListPlayback.
type PlaybackFilter struct {
	UserID string
	Since  time.Time // last seen after
	Limit  int
}

// ListPlayback returns playback sessions, most recent first.
func (s *Store) ListPlayback(ctx context.Context, f PlaybackFilter) ([]Playback, error) {
	q := `SELECT p.id, p.user_id, u.email, u.name, p.profile_id, p.item_type, p.item_id, p.video_id, p.name, p.poster, p.source, p.device, p.ip,
			p.position, p.duration, p.seconds, p.started_at, p.last_seen_at
		FROM playback_sessions p JOIN users u ON u.id = p.user_id WHERE 1 = 1`
	args := []any{}
	if f.UserID != "" {
		q += ` AND p.user_id = ?`
		args = append(args, f.UserID)
	}
	if !f.Since.IsZero() {
		q += ` AND p.last_seen_at >= ?`
		args = append(args, f.Since.UnixMilli())
	}
	q += ` ORDER BY p.last_seen_at DESC LIMIT ?`
	args = append(args, clampLimit(f.Limit, 50, 500))
	rows, err := s.ro.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Playback{}
	for rows.Next() {
		var p Playback
		var started, seen int64
		if err := rows.Scan(&p.ID, &p.UserID, &p.Email, &p.UserName, &p.ProfileID, &p.ItemType, &p.ItemID, &p.VideoID, &p.Name, &p.Poster, &p.Source, &p.Device, &p.IP,
			&p.Position, &p.Duration, &p.Seconds, &started, &seen); err != nil {
			return nil, err
		}
		p.StartedAt, p.LastSeenAt = msToTime(started), msToTime(seen)
		out = append(out, p)
	}
	return out, rows.Err()
}

// WatchingNow returns who is playing something right now.
func (s *Store) WatchingNow(ctx context.Context) ([]Playback, error) {
	return s.ListPlayback(ctx, PlaybackFilter{Since: time.Now().Add(-maxBeatGap), Limit: 200})
}

// TopTitle is a title ranked by watched time.
type TopTitle struct {
	ItemType string `json:"type"`
	ItemID   string `json:"itemId"`
	Name     string `json:"name"`
	Poster   string `json:"poster,omitempty"`
	Seconds  int    `json:"seconds"`
	Viewers  int    `json:"viewers"`
}

// TopTitles ranks what was watched since a moment.
func (s *Store) TopTitles(ctx context.Context, since time.Time, limit int) ([]TopTitle, error) {
	rows, err := s.ro.QueryContext(ctx, `SELECT item_type, item_id, MAX(name), MAX(poster), SUM(seconds), COUNT(DISTINCT user_id)
		FROM playback_sessions WHERE started_at >= ? AND item_id <> '' GROUP BY item_type, item_id
		HAVING SUM(seconds) > 0 ORDER BY SUM(seconds) DESC LIMIT ?`, since.UnixMilli(), clampLimit(limit, 10, 100))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []TopTitle{}
	for rows.Next() {
		var t TopTitle
		if err := rows.Scan(&t.ItemType, &t.ItemID, &t.Name, &t.Poster, &t.Seconds, &t.Viewers); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// DayCount is a value per UTC day ("2006-01-02").
type DayCount map[string]int

// WatchedPerDay sums watched seconds per day since a day (inclusive).
func (s *Store) WatchedPerDay(ctx context.Context, userID string, since time.Time) (DayCount, error) {
	q := `SELECT day, SUM(seconds) FROM playback_daily WHERE day >= ?`
	args := []any{since.UTC().Format("2006-01-02")}
	if userID != "" {
		q += ` AND user_id = ?`
		args = append(args, userID)
	}
	return s.dayCounts(ctx, q+` GROUP BY day`, args...)
}

// LoginsPerDay counts sign-ins per day (ok or failed).
func (s *Store) LoginsPerDay(ctx context.Context, since time.Time, ok bool) (DayCount, error) {
	return s.dayNumbers(ctx, `SELECT created_at / 86400000, COUNT(1) FROM login_events
		WHERE created_at >= ? AND ok = ? GROUP BY 1`, since.UnixMilli(), boolInt(ok))
}

// SignupsPerDay counts new accounts per day.
func (s *Store) SignupsPerDay(ctx context.Context, since time.Time) (DayCount, error) {
	return s.dayNumbers(ctx, `SELECT created_at / 86400000, COUNT(1) FROM users
		WHERE created_at >= ? GROUP BY 1`, since.UnixMilli())
}

// ErrorsPerDay counts recorded errors per day.
func (s *Store) ErrorsPerDay(ctx context.Context, since time.Time) (DayCount, error) {
	return s.dayNumbers(ctx, `SELECT created_at / 86400000, COUNT(1) FROM app_errors
		WHERE created_at >= ? GROUP BY 1`, since.UnixMilli())
}

// ViewersPerDay counts distinct accounts that watched something per day.
func (s *Store) ViewersPerDay(ctx context.Context, since time.Time) (DayCount, error) {
	return s.dayCounts(ctx, `SELECT day, COUNT(DISTINCT user_id) FROM playback_daily WHERE day >= ? AND seconds > 0 GROUP BY day`,
		since.UTC().Format("2006-01-02"))
}

// WatchedPerHour sums the playback seconds by UTC hour of the day (0-23) of
// the sessions started since a moment.
func (s *Store) WatchedPerHour(ctx context.Context, since time.Time) ([24]int, error) {
	var out [24]int
	rows, err := s.ro.QueryContext(ctx, `SELECT started_at / 3600000 % 24, SUM(seconds)
		FROM playback_sessions WHERE started_at >= ? GROUP BY 1`, since.UnixMilli())
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var h, n int
		if err := rows.Scan(&h, &n); err != nil {
			return out, err
		}
		if h >= 0 && h < 24 {
			out[h] = n
		}
	}
	return out, rows.Err()
}

func (s *Store) dayCounts(ctx context.Context, q string, args ...any) (DayCount, error) {
	rows, err := s.ro.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := DayCount{}
	for rows.Next() {
		var d sql.NullString
		var n int
		if err := rows.Scan(&d, &n); err != nil {
			return nil, err
		}
		if d.Valid {
			out[d.String] = n
		}
	}
	return out, rows.Err()
}

// dayNumbers is dayCounts for queries that group by the number of the UTC day
// since 1970: much cheaper than formatting the date of every row.
func (s *Store) dayNumbers(ctx context.Context, q string, args ...any) (DayCount, error) {
	rows, err := s.ro.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := DayCount{}
	for rows.Next() {
		var d int64
		var n int
		if err := rows.Scan(&d, &n); err != nil {
			return nil, err
		}
		out[time.Unix(d*86400, 0).UTC().Format("2006-01-02")] = n
	}
	return out, rows.Err()
}

// UserUsage sums a user's watched time and sessions.
type UserUsage struct {
	Seconds30d   int        `json:"seconds30d"`
	SecondsTotal int        `json:"secondsTotal"`
	Titles       int        `json:"titles"`
	LastWatched  *time.Time `json:"lastWatched,omitempty"`
}

// UsageOf sums the playback of one account.
func (s *Store) UsageOf(ctx context.Context, userID string) (UserUsage, error) {
	var u UserUsage
	var last sql.NullInt64
	err := s.ro.QueryRowContext(ctx, `SELECT COALESCE(SUM(seconds), 0), COUNT(DISTINCT item_id), MAX(last_seen_at) FROM playback_sessions WHERE user_id = ?`, userID).
		Scan(&u.SecondsTotal, &u.Titles, &last)
	if err != nil {
		return u, err
	}
	u.LastWatched = nullMsToTime(last)
	err = s.ro.QueryRowContext(ctx, `SELECT COALESCE(SUM(seconds), 0) FROM playback_daily WHERE user_id = ? AND day >= ?`,
		userID, time.Now().UTC().AddDate(0, 0, -29).Format("2006-01-02")).Scan(&u.Seconds30d)
	return u, err
}

// UsageAll returns the watched seconds of the last 30 days per account.
func (s *Store) UsageAll(ctx context.Context) (map[string]int, error) {
	rows, err := s.ro.QueryContext(ctx, `SELECT user_id, SUM(seconds) FROM playback_daily WHERE day >= ? GROUP BY user_id`,
		time.Now().UTC().AddDate(0, 0, -29).Format("2006-01-02"))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var id string
		var n int
		if err := rows.Scan(&id, &n); err != nil {
			return nil, err
		}
		out[id] = n
	}
	return out, rows.Err()
}

// SessionsPerUser counts the active sessions of each account.
func (s *Store) SessionsPerUser(ctx context.Context) (map[string]int, error) {
	rows, err := s.ro.QueryContext(ctx, `SELECT user_id, COUNT(1) FROM refresh_tokens WHERE revoked_at IS NULL AND expires_at > ? GROUP BY user_id`, nowMs())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var id string
		var n int
		if err := rows.Scan(&id, &n); err != nil {
			return nil, err
		}
		out[id] = n
	}
	return out, rows.Err()
}

// Errors -------------------------------------------------------------------

// Error kinds.
const (
	ErrorServer   = "servidor"
	ErrorApp      = "app"
	ErrorPlayback = "reproducao"
)

// AppError is a failure recorded for the panel.
type AppError struct {
	ID        int64     `json:"id"`
	Kind      string    `json:"kind"`
	UserID    string    `json:"userId,omitempty"`
	Email     string    `json:"email,omitempty"`
	Message   string    `json:"message"`
	Detail    string    `json:"detail,omitempty"`
	Path      string    `json:"path,omitempty"`
	Platform  string    `json:"platform,omitempty"`
	UserAgent string    `json:"userAgent,omitempty"`
	IP        string    `json:"ip,omitempty"`
	CreatedAt time.Time `json:"createdAt"`
}

// maxErrors is how many errors are kept (the oldest go).
const maxErrors = 5000

// AddError records a failure.
func (s *Store) AddError(ctx context.Context, e *AppError) error {
	cut := func(v string, n int) string {
		if len(v) > n {
			return v[:n]
		}
		return v
	}
	_, err := s.db.ExecContext(ctx, `INSERT INTO app_errors (kind, user_id, message, detail, path, platform, user_agent, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		e.Kind, e.UserID, cut(e.Message, 500), cut(e.Detail, 4000), cut(e.Path, 500), cut(e.Platform, 60), cut(e.UserAgent, 255), e.IP, nowMs())
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, `DELETE FROM app_errors WHERE id <= (SELECT id FROM app_errors ORDER BY id DESC LIMIT 1 OFFSET ?)`, maxErrors)
	return err
}

// ListErrors returns recorded failures, newest first.
func (s *Store) ListErrors(ctx context.Context, kind string, limit int) ([]AppError, error) {
	q := `SELECT e.id, e.kind, e.user_id, COALESCE(u.email, ''), e.message, e.detail, e.path, e.platform, e.user_agent, e.ip, e.created_at
		FROM app_errors e LEFT JOIN users u ON u.id = e.user_id`
	args := []any{}
	if kind != "" {
		q += ` WHERE e.kind = ?`
		args = append(args, kind)
	}
	q += ` ORDER BY e.id DESC LIMIT ?`
	args = append(args, clampLimit(limit, 100, 1000))
	rows, err := s.ro.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AppError{}
	for rows.Next() {
		var e AppError
		var created int64
		if err := rows.Scan(&e.ID, &e.Kind, &e.UserID, &e.Email, &e.Message, &e.Detail, &e.Path, &e.Platform, &e.UserAgent, &e.IP, &created); err != nil {
			return nil, err
		}
		e.CreatedAt = msToTime(created)
		out = append(out, e)
	}
	return out, rows.Err()
}

// CountErrors counts failures since a moment, per kind.
func (s *Store) CountErrors(ctx context.Context, since time.Time) (map[string]int, error) {
	rows, err := s.ro.QueryContext(ctx, `SELECT kind, COUNT(1) FROM app_errors WHERE created_at >= ? GROUP BY kind`, since.UnixMilli())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var k string
		var n int
		if err := rows.Scan(&k, &n); err != nil {
			return nil, err
		}
		out[k] = n
	}
	return out, rows.Err()
}

// ClearErrors removes every recorded failure (or one, with id > 0).
func (s *Store) ClearErrors(ctx context.Context, id int64) error {
	if id > 0 {
		res, err := s.db.ExecContext(ctx, `DELETE FROM app_errors WHERE id = ?`, id)
		return affected(res, err)
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM app_errors`)
	return err
}

// PurgePanelData drops old access logs and playback sessions.
func (s *Store) PurgePanelData(ctx context.Context, keep time.Duration) error {
	cutoff := time.Now().Add(-keep)
	for _, q := range []string{
		`DELETE FROM login_events WHERE created_at < ?`,
		`DELETE FROM playback_sessions WHERE last_seen_at < ?`,
		`DELETE FROM app_errors WHERE created_at < ?`,
	} {
		if _, err := s.db.ExecContext(ctx, q, cutoff.UnixMilli()); err != nil {
			return err
		}
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM playback_daily WHERE day < ?`, cutoff.UTC().Format("2006-01-02"))
	return err
}

// DBLatency measures a trivial query.
func (s *Store) DBLatency(ctx context.Context) (time.Duration, error) {
	start := time.Now()
	var one int
	err := s.ro.QueryRowContext(ctx, `SELECT 1`).Scan(&one)
	return time.Since(start), err
}

// CountRows returns the number of rows in a few panel tables.
func (s *Store) CountRows(ctx context.Context) (map[string]int, error) {
	out := map[string]int{}
	for _, t := range []string{"users", "profiles", "library_items", "user_addons", "chat_messages", "login_events", "playback_sessions", "telegram_files"} {
		var n int
		if err := s.ro.QueryRowContext(ctx, `SELECT COUNT(1) FROM `+t).Scan(&n); err != nil {
			return nil, err
		}
		out[t] = n
	}
	return out, nil
}

func clampLimit(n, def, max int) int {
	if n <= 0 {
		return def
	}
	if n > max {
		return max
	}
	return n
}

func escapeLike(v string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(v)
}

// ProfilesPerUser counts the profiles of each account.
func (s *Store) ProfilesPerUser(ctx context.Context) (map[string]int, error) {
	rows, err := s.ro.QueryContext(ctx, `SELECT user_id, COUNT(1) FROM profiles GROUP BY user_id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var id string
		var n int
		if err := rows.Scan(&id, &n); err != nil {
			return nil, err
		}
		out[id] = n
	}
	return out, rows.Err()
}

// LibraryCount sums the library of an account (every profile).
type LibraryCount struct {
	Items      int `json:"items"`
	InProgress int `json:"inProgress"`
	Watched    int `json:"watched"`
}

// LibraryCountOf counts the saved titles of every profile of an account.
func (s *Store) LibraryCountOf(ctx context.Context, userID string) (LibraryCount, error) {
	var c LibraryCount
	err := s.ro.QueryRowContext(ctx, `SELECT COUNT(1),
			COALESCE(SUM(CASE WHEN time_offset > 0 AND flagged_watched = 0 THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN times_watched > 0 OR flagged_watched = 1 THEN 1 ELSE 0 END), 0)
		FROM library_items WHERE removed = 0 AND temp = 0 AND (user_id = ? OR user_id IN (SELECT id FROM profiles WHERE user_id = ?))`,
		userID, userID).Scan(&c.Items, &c.InProgress, &c.Watched)
	return c, err
}
