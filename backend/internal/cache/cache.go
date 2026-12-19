// Package cache implements a small thread-safe LRU cache with per-entry TTL.
package cache

import (
	"container/list"
	"sync"
	"sync/atomic"
	"time"
)

type entry[V any] struct {
	key     string
	value   V
	expires time.Time // the value is served by Get until then
	stale   time.Time // GetStale still serves it (marked stale) until then
}

// Cache is an LRU cache whose entries also expire after a TTL.
type Cache[V any] struct {
	mu      sync.Mutex
	max     int
	ll      *list.List
	items   map[string]*list.Element
	hits    atomic.Int64
	misses  atomic.Int64
	nowFunc func() time.Time
}

// New creates a cache holding at most maxEntries items (minimum 1).
func New[V any](maxEntries int) *Cache[V] {
	if maxEntries < 1 {
		maxEntries = 1
	}
	return &Cache[V]{max: maxEntries, ll: list.New(), items: map[string]*list.Element{}, nowFunc: time.Now}
}

// Get returns the cached value if present and not expired.
func (c *Cache[V]) Get(key string) (V, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if el, ok := c.items[key]; ok {
		e := el.Value.(*entry[V])
		now := c.nowFunc()
		if now.Before(e.expires) {
			c.ll.MoveToFront(el)
			c.hits.Add(1)
			return e.value, true
		}
		if !now.Before(e.stale) {
			c.removeElement(el)
		}
	}
	c.misses.Add(1)
	var zero V
	return zero, false
}

// GetStale returns the value even after its TTL, while it is inside the stale
// window given to SetStale; fresh tells whether the TTL has not passed yet.
// It is the "stale-while-revalidate" read: serve now, refresh in background.
func (c *Cache[V]) GetStale(key string) (value V, fresh, ok bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if el, found := c.items[key]; found {
		e := el.Value.(*entry[V])
		now := c.nowFunc()
		if now.Before(e.stale) || now.Before(e.expires) {
			c.ll.MoveToFront(el)
			c.hits.Add(1)
			return e.value, now.Before(e.expires), true
		}
		c.removeElement(el)
	}
	c.misses.Add(1)
	var zero V
	return zero, false, false
}

// Set stores a value for ttl. A non-positive ttl is ignored.
func (c *Cache[V]) Set(key string, value V, ttl time.Duration) {
	c.SetStale(key, value, ttl, 0)
}

// SetStale stores a value that is fresh for ttl and can still be served by
// GetStale for staleFor after that.
func (c *Cache[V]) SetStale(key string, value V, ttl, staleFor time.Duration) {
	if ttl <= 0 {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	exp := c.nowFunc().Add(ttl)
	st := exp.Add(max(staleFor, 0))
	if el, ok := c.items[key]; ok {
		e := el.Value.(*entry[V])
		e.value, e.expires, e.stale = value, exp, st
		c.ll.MoveToFront(el)
		return
	}
	c.items[key] = c.ll.PushFront(&entry[V]{key: key, value: value, expires: exp, stale: st})
	for c.ll.Len() > c.max {
		c.removeElement(c.ll.Back())
	}
}

// Delete removes a key.
func (c *Cache[V]) Delete(key string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if el, ok := c.items[key]; ok {
		c.removeElement(el)
	}
}

// Purge removes every entry.
func (c *Cache[V]) Purge() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.ll.Init()
	c.items = map[string]*list.Element{}
}

// Stats reports the cache size and hit counters.
type Stats struct {
	Entries int   `json:"entries"`
	Max     int   `json:"max"`
	Hits    int64 `json:"hits"`
	Misses  int64 `json:"misses"`
}

// Stats returns the current counters.
func (c *Cache[V]) Stats() Stats {
	c.mu.Lock()
	n := c.ll.Len()
	c.mu.Unlock()
	return Stats{Entries: n, Max: c.max, Hits: c.hits.Load(), Misses: c.misses.Load()}
}

func (c *Cache[V]) removeElement(el *list.Element) {
	c.ll.Remove(el)
	delete(c.items, el.Value.(*entry[V]).key)
}
