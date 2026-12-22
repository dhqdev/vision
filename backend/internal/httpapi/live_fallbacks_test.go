package httpapi

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

func TestFallbackCacheSharesAndReusesTheSearch(t *testing.T) {
	c := newFallbackCache()
	var calls atomic.Int32
	release := make(chan struct{})
	search := func(context.Context) []channelFallback {
		calls.Add(1)
		<-release
		return []channelFallback{{match: aggregator.ChannelMatch{Score: 1}, streams: []stremio.Stream{{URL: "https://x/1.m3u8"}}}}
	}
	// Two requests for the same channel while the search runs: one search.
	a := c.get(context.Background(), "k", search)
	b := c.get(context.Background(), "k", search)
	close(release)
	for _, ch := range []<-chan []channelFallback{a, b} {
		select {
		case got := <-ch:
			if len(got) != 1 {
				t.Fatalf("got %d fallbacks, want 1", len(got))
			}
		case <-time.After(2 * time.Second):
			t.Fatal("no answer")
		}
	}
	// Later: straight from the cache.
	if got := <-c.get(context.Background(), "k", search); len(got) != 1 {
		t.Fatalf("cached: got %d, want 1", len(got))
	}
	if n := calls.Load(); n != 1 {
		t.Fatalf("search ran %d times, want 1", n)
	}
}

func TestFallbackCacheOutlivesTheRequest(t *testing.T) {
	c := newFallbackCache()
	ctx, cancel := context.WithCancel(context.Background())
	var wg sync.WaitGroup
	wg.Add(1)
	search := func(bg context.Context) []channelFallback {
		defer wg.Done()
		cancel() // the request ended (the channel started with its own source)
		time.Sleep(20 * time.Millisecond)
		if bg.Err() != nil {
			t.Error("the search was cancelled with the request")
		}
		return nil
	}
	c.get(ctx, "k", search)
	wg.Wait()
	time.Sleep(10 * time.Millisecond)
	c.mu.Lock()
	_, ok := c.entries["k"]
	c.mu.Unlock()
	if !ok {
		t.Fatal("the result was not cached")
	}
}

func TestStopWhenFound(t *testing.T) {
	try := func(score float64, url string) bool {
		in := make(chan []channelFallback, 1)
		in <- []channelFallback{{match: aggregator.ChannelMatch{Score: score}, streams: []stremio.Stream{{URL: url}}}}
		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()
		stopped := make(chan struct{})
		out := stopWhenFound(ctx, in, 30*time.Millisecond, func() { close(stopped) })
		if got := <-out; len(got) != 1 {
			t.Fatalf("fallbacks lost: %v", got)
		}
		select {
		case <-stopped:
			return true
		case <-time.After(200 * time.Millisecond):
			return false
		}
	}
	if !try(1, "https://x/1.m3u8") {
		t.Error("the same channel was found: should stop waiting for the slow add-on")
	}
	if try(0.8, "https://x/1.m3u8") {
		t.Error("a regional variant must not replace the channel")
	}
	if try(1, "") {
		t.Error("a match without a source must not replace the channel")
	}
}
