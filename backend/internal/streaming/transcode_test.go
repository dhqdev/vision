package streaming

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"
)

// Changing only the audio does not compete with re-encoding the video: a third
// person watching a dual-audio film gets their language too.
func TestAudioAndVideoConversionsHaveTheirOwnLimits(t *testing.T) {
	tr, src := newTestTranscoder(t)
	tr.slotWait = 50 * time.Millisecond
	convert := func() *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		tr.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/stream/transcode?"+url.Values{"src": {src}}.Encode(), nil))
		return w
	}
	fill := func(slots chan struct{}) {
		for len(slots) < cap(slots) {
			slots <- struct{}{}
		}
	}

	fill(tr.videoSlots)
	if w := convert(); w.Code != http.StatusOK || w.Header().Get("X-Vision-Transcode") != "remux" || w.Body.Len() == 0 {
		t.Fatalf("audio only, with the video conversions full: %d %q, %d bytes", w.Code, w.Header().Get("X-Vision-Transcode"), w.Body.Len())
	}
	if len(tr.audioSlots) != 0 {
		t.Fatal("the slot was not given back")
	}

	fill(tr.audioSlots)
	if w := convert(); w.Code != http.StatusTooManyRequests {
		t.Fatalf("server full: %d, want 429", w.Code)
	}
	// The request being replaced ends while the new one waits.
	tr.slotWait = 10 * time.Second
	go func() {
		time.Sleep(100 * time.Millisecond)
		<-tr.audioSlots
	}()
	if w := convert(); w.Code != http.StatusOK {
		t.Fatalf("a place freed meanwhile: %d, want 200", w.Code)
	}
	if cap(tr.audioSlots) <= cap(tr.videoSlots) {
		t.Errorf("%d audio conversions at once, no more than the %d of video", cap(tr.audioSlots), cap(tr.videoSlots))
	}
}
