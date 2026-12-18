package library

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/store"
)

func newTestService(t *testing.T) (*Service, string) {
	t.Helper()
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	u := &store.User{ID: "u1", Email: "a@b.co", Name: "A", PasswordHash: "x", Role: store.RoleUser}
	if err := st.CreateUser(context.Background(), u); err != nil {
		t.Fatal(err)
	}
	return New(st), u.ID
}

func TestProgressRules(t *testing.T) {
	s, uid := newTestService(t)
	ctx := context.Background()
	meta := MetaInput{ID: "tt0944947", Type: "series", Name: "Game of Thrones"}
	const dur = int64(60 * 60 * 1000) // 1h

	// Watching in 60s steps: time watched accumulates.
	var res *ProgressResult
	var err error
	for off := int64(60_000); off <= dur*75/100; off += 60_000 {
		res, err = s.UpdateProgress(ctx, uid, ProgressInput{MetaInput: meta, VideoID: "tt0944947:1:1", TimeOffset: off, Duration: dur})
		if err != nil {
			t.Fatal(err)
		}
		if res.JustWatched {
			break
		}
	}
	if !res.JustWatched {
		t.Fatalf("expected the episode to be flagged as watched after 70%%: %+v", res.Item.State)
	}
	it := res.Item
	if !it.Temp || !it.Removed {
		t.Errorf("an item only watched should be temp and removed (not in library): temp=%v removed=%v", it.Temp, it.Removed)
	}
	if it.State.TimesWatched != 1 || len(it.State.WatchedVideos) != 1 {
		t.Errorf("state = %+v", it.State)
	}

	// It shows up in continue watching.
	cw, err := s.ContinueWatching(ctx, uid, 10)
	if err != nil || len(cw) != 1 {
		t.Fatalf("continue watching = %v, %v", cw, err)
	}

	// Seeking forward does not count as watched time.
	before := it.State.TimeWatched
	res, err = s.UpdateProgress(ctx, uid, ProgressInput{MetaInput: meta, VideoID: "tt0944947:1:1", TimeOffset: dur * 85 / 100, Duration: dur})
	if err != nil {
		t.Fatal(err)
	}
	if res.Item.State.TimeWatched != before {
		t.Errorf("a seek added watched time: %d -> %d", before, res.Item.State.TimeWatched)
	}

	// Reaching the credits clears the resume position.
	res, err = s.UpdateProgress(ctx, uid, ProgressInput{MetaInput: meta, VideoID: "tt0944947:1:1", TimeOffset: dur * 95 / 100, Duration: dur})
	if err != nil {
		t.Fatal(err)
	}
	if !res.Finished || res.Item.State.TimeOffset != 0 {
		t.Errorf("credits: finished=%v offset=%d", res.Finished, res.Item.State.TimeOffset)
	}
	cw, _ = s.ContinueWatching(ctx, uid, 10)
	if len(cw) != 0 {
		t.Errorf("finished item still in continue watching")
	}

	// Next episode resets per-video counters but keeps the watched list.
	res, err = s.UpdateProgress(ctx, uid, ProgressInput{MetaInput: meta, VideoID: "tt0944947:1:2", TimeOffset: 30_000, Duration: dur,
		Stream: json.RawMessage(`{"infoHash":"abc"}`)})
	if err != nil {
		t.Fatal(err)
	}
	if res.Item.State.VideoID != "tt0944947:1:2" || res.Item.State.TimeWatched != 30_000 || len(res.Item.State.WatchedVideos) != 1 {
		t.Errorf("next episode state = %+v", res.Item.State)
	}
	if string(res.Item.State.LastStream) != `{"infoHash":"abc"}` {
		t.Errorf("last stream = %s", res.Item.State.LastStream)
	}

	// Negative times are rejected.
	if _, err := s.UpdateProgress(ctx, uid, ProgressInput{MetaInput: meta, TimeOffset: -1}); err != ErrBadProgress {
		t.Errorf("negative offset: %v", err)
	}
}

func TestAddRemoveAndWatched(t *testing.T) {
	s, uid := newTestService(t)
	ctx := context.Background()
	if _, err := s.Add(ctx, uid, MetaInput{ID: "tt1", Type: "movie"}); err != ErrInvalid {
		t.Fatalf("missing name should fail: %v", err)
	}
	it, err := s.Add(ctx, uid, MetaInput{ID: "tt1", Type: "movie", Name: "Movie", Poster: "https://img/x.jpg"})
	if err != nil || it.Removed || it.Temp {
		t.Fatalf("add: %+v %v", it, err)
	}
	list, _ := s.List(ctx, uid, store.LibraryFilter{})
	if len(list) != 1 {
		t.Fatalf("library = %d items", len(list))
	}
	it, err = s.MarkWatched(ctx, uid, MetaInput{ID: "tt1"}, nil, true)
	if err != nil || it.State.TimesWatched != 1 || it.State.LastWatched == nil {
		t.Fatalf("watched: %+v %v", it.State, err)
	}
	if _, err := s.Remove(ctx, uid, "tt1"); err != nil {
		t.Fatal(err)
	}
	list, _ = s.List(ctx, uid, store.LibraryFilter{})
	if len(list) != 0 {
		t.Fatalf("removed item still listed")
	}
	list, _ = s.List(ctx, uid, store.LibraryFilter{IncludeRemoved: true})
	if len(list) != 1 {
		t.Fatalf("removed item should be kept for history")
	}
	if err := s.Purge(ctx, uid, "tt1"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Get(ctx, uid, "tt1"); err == nil {
		t.Fatal("purged item still exists")
	}
}

func TestSettings(t *testing.T) {
	s, uid := newTestService(t)
	ctx := context.Background()
	st, err := s.GetSettings(ctx, uid)
	if err != nil || st.InterfaceLanguage != "pt-BR" || st.SubtitleSize != 100 {
		t.Fatalf("defaults: %+v %v", st, err)
	}
	st, err = s.PatchSettings(ctx, uid, json.RawMessage(`{"streamSort":"quality","hideP2P":true}`))
	if err != nil || st.StreamSort != "quality" || !st.HideP2P || st.SubtitleSize != 100 {
		t.Fatalf("patch: %+v %v", st, err)
	}
	if _, err := s.PatchSettings(ctx, uid, json.RawMessage(`{"streamSort":"random"}`)); err == nil {
		t.Fatal("invalid streamSort accepted")
	}
	st, _ = s.GetSettings(ctx, uid)
	if st.StreamSort != "quality" {
		t.Fatal("invalid patch must not be stored")
	}
	st, _ = s.ResetSettings(ctx, uid)
	if st.StreamSort != "addon" {
		t.Fatal("reset failed")
	}
	_ = time.Now
}
