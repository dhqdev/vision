package streaming

import (
	"encoding/base64"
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
	// Mexe em cada byte, e não nas letras: em base64 a última tem bits que não
	// contam, e trocá-la às vezes dava no mesmo conteúdo (1 vez em 256).
	raw, err := base64.RawURLEncoding.DecodeString(ref)
	if err != nil {
		t.Fatal(err)
	}
	for i := range raw {
		raw[i] ^= 1
		if _, err := s.Open(base64.RawURLEncoding.EncodeToString(raw)); err == nil {
			t.Fatalf("tampered ref opened (byte %d)", i)
		}
		raw[i] ^= 1
	}
	if a := s.Alias("torrentio"); a != s.Alias("torrentio") || a == s.Alias("comet") || len(a) != 13 {
		t.Fatalf("alias = %q", a)
	}
}
