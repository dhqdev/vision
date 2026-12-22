package store

import (
	"context"
	"testing"
	"time"
)

func TestHeartbeatCountsWatchedTime(t *testing.T) {
	st, err := Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx := context.Background()
	u := &User{ID: "u1", Email: "a@example.com", Name: "A", PasswordHash: "x", Role: RoleUser}
	if err := st.CreateUser(ctx, u); err != nil {
		t.Fatal(err)
	}
	beat := &PlaybackBeat{ID: "s1", UserID: "u1", ItemType: "movie", ItemID: "tt1", Name: "Filme", Playing: true}
	if n, err := st.Heartbeat(ctx, beat); err != nil || n != 0 {
		t.Fatalf("first beat = %d %v", n, err)
	}
	// 30 s later: 30 s watched.
	back := func(d time.Duration) {
		if _, err := st.db.Exec(`UPDATE playback_sessions SET last_seen_at = last_seen_at - ?`, d.Milliseconds()); err != nil {
			t.Fatal(err)
		}
	}
	back(30 * time.Second)
	if n, _ := st.Heartbeat(ctx, beat); n != 30 {
		t.Fatalf("after 30 s = %d", n)
	}
	// Paused: nothing is added.
	back(30 * time.Second)
	beat.Playing = false
	if n, _ := st.Heartbeat(ctx, beat); n != 30 {
		t.Fatalf("paused = %d", n)
	}
	// A long gap (tab closed) does not count either.
	back(10 * time.Minute)
	beat.Playing = true
	if n, _ := st.Heartbeat(ctx, beat); n != 30 {
		t.Fatalf("after a gap = %d", n)
	}
	day, _ := st.WatchedPerDay(ctx, "u1", time.Now().AddDate(0, 0, -1))
	if day[time.Now().UTC().Format("2006-01-02")] != 30 {
		t.Fatalf("per day = %v", day)
	}
	top, _ := st.TopTitles(ctx, time.Now().Add(-time.Hour), 5)
	if len(top) != 1 || top[0].Seconds != 30 || top[0].Viewers != 1 {
		t.Fatalf("top = %+v", top)
	}
	if now, _ := st.WatchingNow(ctx); len(now) != 1 {
		t.Fatalf("watching = %d", len(now))
	}
	_ = st.EndPlayback(ctx, "s1", "u1")
	if now, _ := st.WatchingNow(ctx); len(now) != 0 {
		t.Fatalf("watching after end = %d", len(now))
	}
	// Errors keep the newest maxErrors.
	for i := 0; i < 3; i++ {
		_ = st.AddError(ctx, &AppError{Kind: ErrorApp, Message: "x"})
	}
	if list, _ := st.ListErrors(ctx, ErrorApp, 10); len(list) != 3 {
		t.Fatalf("errors = %d", len(list))
	}
}

func TestTelegramQueue(t *testing.T) {
	st, err := Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx := context.Background()
	f := &TelegramFile{ContentID: "movie:tt1", ItemType: "movie", ItemID: "tt1", VideoID: "tt1", Title: "Filme", Category: "Filmes", Source: `{"url":"http://x/a.mp4"}`}
	got, queued, err := st.QueueTelegramFile(ctx, f)
	if err != nil || !queued || got.Status != TelegramPending {
		t.Fatalf("queue = %+v %v %v", got, queued, err)
	}
	if _, queued, _ := st.QueueTelegramFile(ctx, f); queued {
		t.Fatal("queued twice")
	}
	c, err := st.ClaimNextTelegramFile(ctx)
	if err != nil || c.Status != TelegramSending {
		t.Fatalf("claim = %+v %v", c, err)
	}
	if _, err := st.ClaimNextTelegramFile(ctx); err != ErrNotFound {
		t.Fatalf("second claim = %v", err)
	}
	if err := st.FinishTelegramFile(ctx, c.ID, []TelegramPart{{MessageID: 77, Size: 1234}}, 1920, 800, 5400); err != nil {
		t.Fatal(err)
	}
	a, err := st.ArchivedFor(ctx, "movie", "tt1")
	if err != nil || a.MessageID != 77 || a.SizeBytes != 1234 {
		t.Fatalf("archived = %+v %v", a, err)
	}
	cats, _ := st.TelegramCategories(ctx)
	if len(cats) != 1 || cats[0] != "Filmes" {
		t.Fatalf("categories = %v", cats)
	}
	counts, bytes, _ := st.TelegramCounts(ctx)
	if counts[TelegramDone] != 1 || bytes != 1234 {
		t.Fatalf("counts = %v %d", counts, bytes)
	}
}

// Migration 0009: accounts that already exist get their last access from the
// newest session they opened themselves (not from "entrar como").
func TestLastAccessMigration(t *testing.T) {
	st, err := Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx := context.Background()
	for _, id := range []string{"u1", "u2", "u3"} {
		if err := st.CreateUser(ctx, &User{ID: id, Email: id + "@example.com", Name: id, PasswordHash: "x", Role: RoleUser}); err != nil {
			t.Fatal(err)
		}
	}
	old := time.Now().Add(-40 * 24 * time.Hour)
	recent := time.Now().Add(-2 * time.Hour)
	tok := func(id, user string, at time.Time, byAdmin string) {
		t.Helper()
		if err := st.CreateRefreshToken(ctx, &RefreshToken{ID: id, UserID: user, TokenHash: id, CreatedAt: at, ExpiresAt: at.Add(time.Hour), ByAdmin: byAdmin}); err != nil {
			t.Fatal(err)
		}
	}
	// u1 logged in with the password long ago but stayed signed in (refreshed 2 h ago).
	if _, err := st.db.Exec(`UPDATE users SET last_login_at = ? WHERE id = 'u1'`, old.UnixMilli()); err != nil {
		t.Fatal(err)
	}
	tok("a", "u1", old, "")
	tok("b", "u1", recent, "")
	// u2 only has a session opened by the super admin.
	tok("c", "u2", recent, "root")
	// Run the migration again on this data.
	if _, err := st.db.Exec(`DELETE FROM schema_migrations WHERE version LIKE '0009%'`); err != nil {
		t.Fatal(err)
	}
	if err := st.migrate(ctx); err != nil {
		t.Fatal(err)
	}
	got := func(id string) *time.Time {
		u, err := st.GetUserByID(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		return u.LastLoginAt
	}
	if a := got("u1"); a == nil || a.UnixMilli() != recent.UnixMilli() {
		t.Fatalf("u1 = %v, want %v", a, recent)
	}
	if a := got("u2"); a != nil {
		t.Fatalf("u2 = %v: entering as the user is not her access", a)
	}
	if a := got("u3"); a != nil {
		t.Fatalf("u3 = %v: never signed in", a)
	}
}
