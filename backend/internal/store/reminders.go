package store

import (
	"context"
	"time"
)

// PushSubscription is a device (browser or installed app) that accepted
// notifications, tied to the profile it was using.
type PushSubscription struct {
	Endpoint  string
	UserID    string
	ProfileID string
	P256dh    string
	Auth      string
}

// Reminder is a TV show or game a profile asked to be told about.
type Reminder struct {
	ID            int64     `json:"id"`
	ProfileID     string    `json:"-"`
	ChannelType   string    `json:"channelType"`
	ChannelID     string    `json:"channelId"`
	ChannelName   string    `json:"channelName"`
	ChannelLogo   string    `json:"channelLogo,omitempty"`
	Title         string    `json:"title"`
	Start         time.Time `json:"start"`
	End           time.Time `json:"end"`
	MinutesBefore int       `json:"minutesBefore"`
	Sent          bool      `json:"sent"`
}

// SavePushSubscription registers a device for a profile. The same device can
// serve several profiles of the account, never two accounts at once.
func (s *Store) SavePushSubscription(ctx context.Context, p *PushSubscription) error {
	now := nowMs()
	if _, err := s.db.ExecContext(ctx, `DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id <> ?`, p.Endpoint, p.UserID); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, `INSERT INTO push_subscriptions (endpoint, user_id, profile_id, p256dh, auth, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (endpoint, profile_id) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, updated_at = excluded.updated_at`,
		p.Endpoint, p.UserID, p.ProfileID, p.P256dh, p.Auth, now, now)
	if err != nil {
		return err
	}
	// Browsers change the endpoint now and then: only the newest ones stay.
	_, err = s.db.ExecContext(ctx, `DELETE FROM push_subscriptions WHERE profile_id = ? AND endpoint NOT IN (
		SELECT endpoint FROM push_subscriptions WHERE profile_id = ? ORDER BY updated_at DESC LIMIT 20)`, p.ProfileID, p.ProfileID)
	return err
}

// DeletePushSubscription forgets a device of a profile (the others that use the
// same device go on). profileID "" removes it from everybody: the push service
// said it no longer exists.
func (s *Store) DeletePushSubscription(ctx context.Context, profileID, endpoint string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM push_subscriptions WHERE endpoint = ? AND (? = '' OR profile_id = ?)`, endpoint, profileID, profileID)
	return err
}

// PushSubscriptions lists the devices of a profile.
func (s *Store) PushSubscriptions(ctx context.Context, profileID string) ([]PushSubscription, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT endpoint, user_id, profile_id, p256dh, auth FROM push_subscriptions
		WHERE profile_id = ? ORDER BY updated_at DESC`, profileID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []PushSubscription{}
	for rows.Next() {
		var p PushSubscription
		if err := rows.Scan(&p.Endpoint, &p.UserID, &p.ProfileID, &p.P256dh, &p.Auth); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

const reminderCols = `id, profile_id, channel_type, channel_id, channel_name, channel_logo, title, starts_at, ends_at, minutes_before, sent_at`

func (s *Store) reminders(ctx context.Context, where string, args ...any) ([]Reminder, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+reminderCols+` FROM tv_reminders WHERE `+where+` ORDER BY starts_at, id`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Reminder{}
	for rows.Next() {
		var r Reminder
		var start, end, sent int64
		if err := rows.Scan(&r.ID, &r.ProfileID, &r.ChannelType, &r.ChannelID, &r.ChannelName, &r.ChannelLogo, &r.Title, &start, &end, &r.MinutesBefore, &sent); err != nil {
			return nil, err
		}
		r.Start, r.End, r.Sent = time.UnixMilli(start).UTC(), time.UnixMilli(end).UTC(), sent > 0
		out = append(out, r)
	}
	return out, rows.Err()
}

// SaveReminder adds a reminder, or changes how early the existing one of the
// same channel and time is sent. It fills r.ID.
func (s *Store) SaveReminder(ctx context.Context, r *Reminder) error {
	return s.db.QueryRowContext(ctx, `INSERT INTO tv_reminders
		(profile_id, channel_type, channel_id, channel_name, channel_logo, title, starts_at, ends_at, minutes_before, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (profile_id, channel_type, channel_id, starts_at) DO UPDATE SET
			title = excluded.title, ends_at = excluded.ends_at, minutes_before = excluded.minutes_before,
			channel_name = excluded.channel_name, channel_logo = excluded.channel_logo
		RETURNING id`,
		r.ProfileID, r.ChannelType, r.ChannelID, r.ChannelName, r.ChannelLogo, r.Title,
		r.Start.UnixMilli(), r.End.UnixMilli(), r.MinutesBefore, nowMs()).Scan(&r.ID)
}

// Reminders lists what a profile asked for and has not ended.
func (s *Store) Reminders(ctx context.Context, profileID string, now time.Time) ([]Reminder, error) {
	return s.reminders(ctx, `profile_id = ? AND ends_at > ?`, profileID, now.UnixMilli())
}

// PendingReminders lists every reminder not sent yet that starts before until.
func (s *Store) PendingReminders(ctx context.Context, now, until time.Time) ([]Reminder, error) {
	return s.reminders(ctx, `sent_at = 0 AND ends_at > ? AND starts_at <= ?`, now.UnixMilli(), until.UnixMilli())
}

// MoveReminder follows a change of time in the program guide. When the profile
// already has one at the new time, the old one is dropped.
func (s *Store) MoveReminder(ctx context.Context, id int64, start, end time.Time) error {
	res, err := s.db.ExecContext(ctx, `UPDATE OR IGNORE tv_reminders SET starts_at = ?, ends_at = ? WHERE id = ?`, start.UnixMilli(), end.UnixMilli(), id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		_, err = s.db.ExecContext(ctx, `DELETE FROM tv_reminders WHERE id = ?`, id)
	}
	return err
}

// MarkReminderSent records that the notification went out.
func (s *Store) MarkReminderSent(ctx context.Context, id int64) error {
	_, err := s.db.ExecContext(ctx, `UPDATE tv_reminders SET sent_at = ? WHERE id = ?`, nowMs(), id)
	return err
}

// SetReminderMinutes changes how early the pending reminders are sent.
func (s *Store) SetReminderMinutes(ctx context.Context, profileID string, minutes int) error {
	_, err := s.db.ExecContext(ctx, `UPDATE tv_reminders SET minutes_before = ? WHERE profile_id = ? AND sent_at = 0`, minutes, profileID)
	return err
}

// DeleteReminder removes one reminder of the profile.
func (s *Store) DeleteReminder(ctx context.Context, profileID string, id int64) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM tv_reminders WHERE id = ? AND profile_id = ?`, id, profileID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

// PurgeReminders drops the reminders of shows that ended before cutoff.
func (s *Store) PurgeReminders(ctx context.Context, cutoff time.Time) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM tv_reminders WHERE ends_at < ?`, cutoff.UnixMilli())
	return err
}
