package mercadopago

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"testing"
)

func TestValidNotice(t *testing.T) {
	sign := func(manifest string) string {
		m := hmac.New(sha256.New, []byte("segredo"))
		m.Write([]byte(manifest))
		return "ts=1700000000, v1=" + hex.EncodeToString(m.Sum(nil))
	}
	full := sign("id:123;request-id:abc;ts:1700000000;")
	for _, c := range []struct {
		name, secret, sig, req, id string
		want                       bool
	}{
		{"right", "segredo", full, "abc", "123", true},
		{"without request id", "segredo", sign("id:123;ts:1700000000;"), "", "123", true},
		{"other payment", "segredo", full, "abc", "124", false},
		{"other secret", "outro", full, "abc", "123", false},
		{"no signature", "segredo", "", "abc", "123", false},
		{"no secret", "", full, "abc", "123", false},
	} {
		if got := ValidNotice(c.secret, c.sig, c.req, c.id); got != c.want {
			t.Errorf("%s: got %v", c.name, got)
		}
	}
}

func TestLooksLikePublicKey(t *testing.T) {
	if !LooksLikePublicKey("APP_USR-0a1b2c3d-0a1b-0a1b-0a1b-0a1b2c3d4e5f") {
		t.Error("public key not recognised")
	}
	if LooksLikePublicKey("APP_USR-1234567890123456-010203-0123456789abcdef0123456789abcdef-123456789") {
		t.Error("access token taken for a public key")
	}
}
