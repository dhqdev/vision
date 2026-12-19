package streaming

import (
	"testing"
	"time"
)

func TestSealOpenAlias(t *testing.T) {
	s := NewSigner([]byte("segredo"), time.Hour)
	ref := s.Seal([]byte(`{"infoHash":"abc"}`))
	b, err := s.Open(ref)
	if err != nil || string(b) != `{"infoHash":"abc"}` {
		t.Fatalf("open = %s, %v", b, err)
	}
	if _, err := NewSigner([]byte("outro"), time.Hour).Open(ref); err == nil {
		t.Fatal("another key opened the ref")
	}
	if _, err := s.Open(ref[:len(ref)-2] + "xx"); err == nil {
		t.Fatal("tampered ref opened")
	}
	if a := s.Alias("torrentio"); a != s.Alias("torrentio") || a == s.Alias("comet") || len(a) != 13 {
		t.Fatalf("alias = %q", a)
	}
}
