package cache

import (
	"encoding/gob"
	"io"
	"time"
)

type saved[V any] struct {
	Key            string
	Value          V
	Expires, Stale time.Time
}

// Snapshot writes the entries that are still worth something after a restart
// (the ones with a stale window), most recently used first, until size (given
// by the caller for each value) adds up to maxBytes.
func (c *Cache[V]) Snapshot(w io.Writer, size func(V) int, maxBytes int) (int, error) {
	c.mu.Lock()
	now, total := c.nowFunc(), 0
	var list []saved[V]
	for el := c.ll.Front(); el != nil; el = el.Next() {
		e := el.Value.(*entry[V])
		if !e.stale.After(e.expires) || !now.Before(e.stale) {
			continue
		}
		if total += size(e.value); total > maxBytes {
			break
		}
		list = append(list, saved[V]{e.key, e.value, e.expires, e.stale})
	}
	c.mu.Unlock()
	return len(list), gob.NewEncoder(w).Encode(list)
}

// Restore loads a snapshot; entries already in the cache are kept.
func (c *Cache[V]) Restore(r io.Reader) (int, error) {
	var list []saved[V]
	if err := gob.NewDecoder(r).Decode(&list); err != nil {
		return 0, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	now, n := c.nowFunc(), 0
	for _, s := range list {
		if _, ok := c.items[s.Key]; ok || !now.Before(s.Stale) || c.ll.Len() >= c.max {
			continue
		}
		c.items[s.Key] = c.ll.PushBack(&entry[V]{key: s.Key, value: s.Value, expires: s.Expires, stale: s.Stale})
		n++
	}
	return n, nil
}
