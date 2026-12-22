package cache

import (
	"encoding/gob"
	"errors"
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
// by the caller for each value) adds up to maxBytes. One at a time, so that it
// does not need the memory for a second copy of the cache.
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
	enc := gob.NewEncoder(w)
	for i := range list {
		if err := enc.Encode(&list[i]); err != nil {
			return i, err
		}
	}
	return len(list), nil
}

// Restore loads a snapshot; entries already in the cache are kept. A file cut
// short is an error, but what came before the cut stays.
func (c *Cache[V]) Restore(r io.Reader) (int, error) {
	dec, n := gob.NewDecoder(r), 0
	for {
		var s saved[V]
		if err := dec.Decode(&s); errors.Is(err, io.EOF) {
			return n, nil
		} else if err != nil {
			return n, err
		}
		c.mu.Lock()
		if _, ok := c.items[s.Key]; !ok && c.nowFunc().Before(s.Stale) && c.ll.Len() < c.max {
			c.items[s.Key] = c.ll.PushBack(&entry[V]{key: s.Key, value: s.Value, expires: s.Expires, stale: s.Stale})
			n++
		}
		c.mu.Unlock()
	}
}
