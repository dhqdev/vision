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
	expires time.Time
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
		if c.nowFunc().Before(e.expires) {
			c.ll.MoveToFront(el)
			c.hits.Add(1)
			return e.value, true
		}
		c.removeElement(el)
	}
	c.misses.Add(1)
	var zero V
	return zero, false
}

// Set stores a value for ttl. A non-positive ttl is ignored.
func (c *Cache[V]) Set(key string, value V, ttl time.Duration) {
	if ttl <= 0 {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	exp := c.nowFunc().Add(ttl)
	if el, ok := c.items[key]; ok {
		e := el.Value.(*entry[V])
		e.value, e.expires = value, exp
		c.ll.MoveToFront(el)
		return
	}
	c.items[key] = c.ll.PushFront(&entry[V]{key: key, value: value, expires: exp})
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
