package cache

import (
	"testing"
	"time"
)

func TestLRUAndTTL(t *testing.T) {
	c := New[int](2)
	c.Set("a", 1, time.Minute)
	c.Set("b", 2, time.Minute)
	if v, ok := c.Get("a"); !ok || v != 1 { // "a" becomes most recent
		t.Fatal("a missing")
	}
	c.Set("c", 3, time.Minute) // evicts "b"
	if _, ok := c.Get("b"); ok {
		t.Fatal("b should have been evicted")
	}
	if _, ok := c.Get("c"); !ok {
		t.Fatal("c missing")
	}
	c.Set("x", 9, -time.Second) // already expired
	if _, ok := c.Get("x"); ok {
		t.Fatal("expired entry returned")
	}
	st := c.Stats()
	if st.Max != 2 || st.Hits == 0 || st.Misses == 0 {
		t.Fatalf("stats = %+v", st)
	}
	c.Purge()
	if c.Stats().Entries != 0 {
		t.Fatal("purge failed")
	}
}

func TestStaleWhileRevalidate(t *testing.T) {
	now := time.Unix(1000, 0)
	c := New[string](4)
	c.nowFunc = func() time.Time { return now }
	c.SetStale("k", "v", time.Minute, time.Hour)
	if v, fresh, ok := c.GetStale("k"); !ok || !fresh || v != "v" {
		t.Fatalf("fresh read = %q %v %v", v, fresh, ok)
	}
	now = now.Add(2 * time.Minute) // past the TTL, inside the stale window
	if _, ok := c.Get("k"); ok {
		t.Fatal("Get must not serve a stale value")
	}
	if v, fresh, ok := c.GetStale("k"); !ok || fresh || v != "v" {
		t.Fatalf("stale read = %q %v %v", v, fresh, ok)
	}
	now = now.Add(2 * time.Hour) // past the stale window
	if _, _, ok := c.GetStale("k"); ok {
		t.Fatal("value served after the stale window")
	}
}
