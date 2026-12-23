package store

import (
	"context"
	"path/filepath"
	"testing"
	"time"
)

func openOnDisk(t *testing.T) *Store {
	t.Helper()
	st, err := Open(filepath.Join(t.TempDir(), "vision.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	return st
}

// A long report, or a long write, must not hold the screens of who is watching.
func TestReadsDoNotBlockEachOther(t *testing.T) {
	st := openOnDisk(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for _, id := range []string{"u1", "u2"} {
		if err := st.CreateUser(ctx, &User{ID: id, Email: id + "@example.com", Name: id, PasswordHash: "x", Role: RoleUser}); err != nil {
			t.Fatal(err)
		}
	}
	rows, err := st.ro.QueryContext(ctx, `SELECT id FROM users`) // a report still being read
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	if !rows.Next() {
		t.Fatal("no users")
	}
	if err := st.PutSettings(ctx, "u1", []byte(`{"a":1}`)); err != nil {
		t.Fatalf("write during a report: %v", err)
	}
	// What was just written is seen by the next read.
	if b, err := st.GetSettings(ctx, "u1"); err != nil || string(b) != `{"a":1}` {
		t.Fatalf("read after write = %s %v", b, err)
	}
	tx, err := st.db.BeginTx(ctx, nil) // a write in progress
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `UPDATE users SET name = 'outro'`); err != nil {
		t.Fatal(err)
	}
	if u, err := st.GetUserByID(ctx, "u1"); err != nil || u.Name != "u1" {
		t.Fatalf("read during a write = %+v %v", u, err)
	}
}

func TestReadConnectionsCannotWrite(t *testing.T) {
	st := openOnDisk(t)
	if _, err := st.ro.Exec(`DELETE FROM users`); err == nil {
		t.Fatal("a read connection changed the database")
	}
}

func TestPanelSeriesPerDay(t *testing.T) {
	st := openOnDisk(t)
	ctx := context.Background()
	at := func(s string) int64 {
		d, err := time.Parse(time.RFC3339, s)
		if err != nil {
			t.Fatal(err)
		}
		return d.UnixMilli()
	}
	for _, e := range []struct {
		when string
		ok   int
	}{{"2026-03-01T00:00:00Z", 1}, {"2026-03-01T23:59:59Z", 1}, {"2026-03-02T00:00:00Z", 1}, {"2026-03-02T10:00:00Z", 0}} {
		if _, err := st.db.Exec(`INSERT INTO login_events (email, ok, reason, ip, user_agent, created_at) VALUES ('a', ?, '', '', '', ?)`, e.ok, at(e.when)); err != nil {
			t.Fatal(err)
		}
	}
	since := time.UnixMilli(at("2026-02-01T00:00:00Z"))
	got, err := st.LoginsPerDay(ctx, since, true)
	if err != nil || len(got) != 2 || got["2026-03-01"] != 2 || got["2026-03-02"] != 1 {
		t.Errorf("logins per day = %v %v", got, err)
	}
	if got, err := st.LoginsPerDay(ctx, since, false); err != nil || len(got) != 1 || got["2026-03-02"] != 1 {
		t.Errorf("failed logins per day = %v %v", got, err)
	}
	if err := st.CreateUser(ctx, &User{ID: "u1", Email: "a@example.com", Name: "A", PasswordHash: "x", Role: RoleUser}); err != nil {
		t.Fatal(err)
	}
	for i, when := range []string{"2026-03-01T21:10:00Z", "2026-03-02T21:59:59Z", "2026-03-02T22:00:00Z"} {
		if _, err := st.Heartbeat(ctx, &PlaybackBeat{ID: when, UserID: "u1", ItemType: "movie", ItemID: "tt1"}); err != nil {
			t.Fatal(err)
		}
		if _, err := st.db.Exec(`UPDATE playback_sessions SET started_at = ?, seconds = ? WHERE id = ?`, at(when), 10*(i+1), when); err != nil {
			t.Fatal(err)
		}
	}
	if h, err := st.WatchedPerHour(ctx, since); err != nil || h[21] != 30 || h[22] != 30 || h[0] != 0 {
		t.Errorf("watched per hour = %v %v", h, err)
	}
}
