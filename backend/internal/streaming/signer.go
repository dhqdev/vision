// Package streaming is Vision's own streaming server. Stremio's streaming
// server (server.js) is closed source, so this package reimplements the parts
// a client needs: BitTorrent streaming with HTTP range support, an HTTP proxy
// that applies add-on proxyHeaders (including HLS playlist rewriting),
// subtitle conversion to WebVTT and on-the-fly remux/transcode with ffmpeg.
package streaming

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"net/url"
	"strconv"
	"time"
)

// ErrBadSignature is returned for missing, invalid or expired signatures.
var ErrBadSignature = errors.New("invalid or expired stream link")

// Signer creates short-lived signed URLs. Media elements (<video>, VLC,
// ffmpeg) cannot send Authorization headers, so media endpoints are
// authenticated by an HMAC over the path and query instead.
type Signer struct {
	key []byte
	ttl time.Duration
	now func() time.Time
}

// NewSigner derives a dedicated key from the server secret.
func NewSigner(secret []byte, ttl time.Duration) *Signer {
	m := hmac.New(sha256.New, secret)
	m.Write([]byte("vision/stream-url/v1"))
	return &Signer{key: m.Sum(nil), ttl: ttl, now: time.Now}
}

// Sign returns path?query&exp=...&sig=... valid for the signer TTL.
func (s *Signer) Sign(path string, q url.Values) string {
	return s.SignFor(path, q, s.ttl)
}

// SignFor signs with an explicit TTL.
func (s *Signer) SignFor(path string, q url.Values, ttl time.Duration) string {
	v := url.Values{}
	for k, vals := range q {
		v[k] = append([]string(nil), vals...)
	}
	v.Del("sig")
	v.Set("exp", strconv.FormatInt(s.now().Add(ttl).Unix(), 10))
	v.Set("sig", s.mac(path, v))
	return path + "?" + v.Encode()
}

// Verify checks the signature of a request path and query.
func (s *Signer) Verify(path string, q url.Values) error {
	sig := q.Get("sig")
	exp, err := strconv.ParseInt(q.Get("exp"), 10, 64)
	if sig == "" || err != nil {
		return ErrBadSignature
	}
	if s.now().Unix() > exp {
		return ErrBadSignature
	}
	want := s.mac(path, q)
	if subtle.ConstantTimeCompare([]byte(sig), []byte(want)) != 1 {
		return ErrBadSignature
	}
	return nil
}

// UnsignedParams may be changed by the client without invalidating a signed
// URL: they only select a position or a track inside the signed resource
// (players seek a transcoded stream by rewriting "t"; "replace" names the
// HLS session a seek supersedes; "preview" asks for a lighter read for the
// seek-bar thumbnails; "archive" says it is read for the Telegram archive, at
// the pace of who is watching; "keyframes" asks a probe for them instead, and
// "frame" for the picture of a point, "near" only if it is at hand).
var UnsignedParams = map[string]bool{"t": true, "audio": true, "lang": true, "orig": true, "replace": true, "preview": true, "archive": true,
	"keyframes": true, "frame": true, "near": true}

func (s *Signer) mac(path string, q url.Values) string {
	v := url.Values{}
	for k, vals := range q {
		if k != "sig" && !UnsignedParams[k] {
			v[k] = vals
		}
	}
	m := hmac.New(sha256.New, s.key)
	m.Write([]byte(path))
	m.Write([]byte{'\n'})
	m.Write([]byte(v.Encode())) // Encode sorts keys: canonical form
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil)[:18])
}

// Alias is a stable, opaque name for v (an add-on key, a binge group...):
// the client can send it back without learning what it stands for.
func (s *Signer) Alias(v string) string {
	m := hmac.New(sha256.New, s.key)
	m.Write([]byte("alias\x00" + v))
	return "f" + hex.EncodeToString(m.Sum(nil))[:12]
}

// Seal encrypts b for the client to hold and send back (AES-GCM, key derived
// from the signer key): the client cannot read or forge it.
func (s *Signer) Seal(b []byte) string {
	g := s.gcm()
	nonce := make([]byte, g.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return ""
	}
	return base64.RawURLEncoding.EncodeToString(g.Seal(nonce, nonce, b, []byte("vision-ref")))
}

// Open reverses Seal.
func (s *Signer) Open(v string) ([]byte, error) {
	raw, err := base64.RawURLEncoding.DecodeString(v)
	g := s.gcm()
	if err != nil || len(raw) < g.NonceSize() {
		return nil, ErrBadSignature
	}
	out, err := g.Open(nil, raw[:g.NonceSize()], raw[g.NonceSize():], []byte("vision-ref"))
	if err != nil {
		return nil, ErrBadSignature
	}
	return out, nil
}

func (s *Signer) gcm() cipher.AEAD {
	m := hmac.New(sha256.New, s.key)
	m.Write([]byte("seal"))
	block, _ := aes.NewCipher(m.Sum(nil))
	g, _ := cipher.NewGCM(block)
	return g
}
