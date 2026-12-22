package cache

import (
	"bytes"
	"testing"
	"time"
)

func TestSnapshotRestore(t *testing.T) {
	now := time.Now()
	c := New[[]byte](10)
	c.nowFunc = func() time.Time { return now }
	size := func(b []byte) int { return len(b) }
	c.Set("stream", []byte("link que expira"), time.Hour) // no stale window: not saved
	c.SetStale("old", []byte("velho"), time.Minute, time.Minute)
	c.SetStale("catalog", []byte("fileira"), time.Minute, time.Hour)
	c.SetStale("meta", []byte("ficha"), time.Minute, time.Hour)
	now = now.Add(10 * time.Minute)

	var buf bytes.Buffer
	if n, err := c.Snapshot(&buf, size, 1<<20); err != nil || n != 2 {
		t.Fatalf("saved %d entries, err %v; want 2", n, err)
	}
	whole := buf.Bytes()
	d := New[[]byte](10)
	d.nowFunc = c.nowFunc
	d.SetStale("meta", []byte("ficha nova"), time.Minute, time.Hour)
	if n, err := d.Restore(&buf); err != nil || n != 1 {
		t.Fatalf("restored %d entries, err %v; want 1", n, err)
	}
	if v, fresh, ok := d.GetStale("catalog"); !ok || fresh || string(v) != "fileira" {
		t.Errorf("catalog = %q fresh=%v ok=%v; want the stale row", v, fresh, ok)
	}
	if v, _, _ := d.GetStale("meta"); string(v) != "ficha nova" {
		t.Errorf("meta = %q: the snapshot replaced a newer entry", v)
	}
	if n, _ := c.Snapshot(&bytes.Buffer{}, size, 6); n != 1 {
		t.Errorf("saved %d entries over the size limit, want 1", n)
	}
	if _, err := New[[]byte](10).Restore(bytes.NewReader([]byte("lixo"))); err == nil {
		t.Error("a broken file must be an error")
	}
	cut := New[[]byte](10)
	cut.nowFunc = c.nowFunc
	if n, err := cut.Restore(bytes.NewReader(whole[:len(whole)-5])); err == nil || n != 1 {
		t.Errorf("file cut short: %d entries, err %v; want the first one and an error", n, err)
	}
}
