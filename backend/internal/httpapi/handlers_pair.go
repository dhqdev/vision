package httpapi

import (
	"context"
	"crypto/rand"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/dhqdev/vision/backend/internal/auth"
	"github.com/dhqdev/vision/backend/internal/store"
)

// Signing in on a TV without typing: the TV asks for a short code and shows it
// (with a QR code); someone already signed in confirms it on the phone; the TV,
// which keeps asking with its own secret, receives a session. The code on the
// screen alone never gives access to anything.
//
// The requests live in memory: the API runs as a single replica and they last
// a few minutes. After a restart the TV just asks for another code.
const (
	pairTTL      = 10 * time.Minute
	pairInterval = 3 // seconds between two questions of the TV
	pairMax      = 5000
	pairPerIP    = 20
	pairCodeLen  = 6
	// No vowels (no words by accident) and nothing that looks alike on a TV
	// seen from the sofa (0/O, 1/I/L, 2/Z, 5/S, 8/B).
	pairAlphabet = "CDFGHJKMNPQRTVWXY34679"
)

type pairRequest struct {
	code, secretHash string
	device, ip       string
	expires          time.Time
	userID           string // who confirmed it
	denied           bool
}

type pairBook struct {
	mu       sync.Mutex
	byCode   map[string]*pairRequest
	bySecret map[string]*pairRequest
	now      func() time.Time
}

func newPairBook() *pairBook {
	return &pairBook{byCode: map[string]*pairRequest{}, bySecret: map[string]*pairRequest{}, now: time.Now}
}

func (b *pairBook) drop(p *pairRequest) {
	delete(b.byCode, p.code)
	delete(b.bySecret, p.secretHash)
}

// create registers a new request, or reports false when there are too many.
func (b *pairBook) create(device, ip string) (code, secret string, ok bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	now := b.now()
	var same []*pairRequest
	for _, p := range b.byCode {
		if now.After(p.expires) {
			b.drop(p)
		} else if p.ip == ip {
			same = append(same, p)
		}
	}
	if len(same) >= pairPerIP { // a TV that keeps reloading: the oldest one leaves
		oldest := same[0]
		for _, p := range same {
			if p.expires.Before(oldest.expires) {
				oldest = p
			}
		}
		b.drop(oldest)
	}
	if len(b.byCode) >= pairMax {
		return "", "", false
	}
	for {
		code = newPairCode()
		if b.byCode[code] == nil {
			break
		}
	}
	secret = auth.NewOpaqueToken()
	p := &pairRequest{code: code, secretHash: auth.HashToken(secret), device: device, ip: ip, expires: now.Add(pairTTL)}
	b.byCode[p.code], b.bySecret[p.secretHash] = p, p
	return code, secret, true
}

func newPairCode() string {
	out := make([]byte, 0, pairCodeLen)
	buf := make([]byte, 32)
	limit := 256 - 256%len(pairAlphabet)
	for {
		_, _ = rand.Read(buf)
		for _, c := range buf {
			if int(c) >= limit {
				continue
			}
			if out = append(out, pairAlphabet[int(c)%len(pairAlphabet)]); len(out) == pairCodeLen {
				return string(out)
			}
		}
	}
}

// normalizePairCode accepts "abc-def", "ABC DEF"…
func normalizePairCode(s string) string {
	return strings.Map(func(r rune) rune {
		if (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			return r
		}
		return -1
	}, strings.ToUpper(s))
}

// find returns a copy of the request that still waits for an answer.
func (b *pairBook) find(code string) (pairRequest, bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	p := b.byCode[normalizePairCode(code)]
	if p == nil || b.now().After(p.expires) || p.denied || p.userID != "" {
		return pairRequest{}, false
	}
	return *p, true
}

// answer confirms (userID) or refuses ("") a request, once.
func (b *pairBook) answer(code, userID string) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	p := b.byCode[normalizePairCode(code)]
	if p == nil || b.now().After(p.expires) || p.denied || p.userID != "" {
		return false
	}
	p.userID, p.denied = userID, userID == ""
	return true
}

type pairState int

const (
	pairGone pairState = iota
	pairWaiting
	pairDenied
	pairConfirmed
)

// collect is the TV's question. A confirmed (or refused) request is answered
// only once.
func (b *pairBook) collect(secret string) (state pairState, userID string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	p := b.bySecret[auth.HashToken(secret)]
	switch {
	case p == nil:
		return pairGone, ""
	case b.now().After(p.expires):
		b.drop(p)
		return pairGone, ""
	case p.denied:
		b.drop(p)
		return pairDenied, ""
	case p.userID == "":
		return pairWaiting, ""
	}
	b.drop(p)
	return pairConfirmed, p.userID
}

func (s *Server) handlePairStart(w http.ResponseWriter, r *http.Request) {
	code, secret, ok := s.pairs.create(deviceName(r.UserAgent()), s.clientIP(r))
	if !ok {
		writeError(w, r, http.StatusServiceUnavailable, "too_many_codes", "too many codes waiting, try again in a few minutes")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"code": code, "secret": secret, "expiresIn": int(pairTTL.Seconds()), "interval": pairInterval,
	})
}

func (s *Server) handlePairToken(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Secret string `json:"secret"`
	}
	if err := readJSON(r, &in); err != nil || in.Secret == "" {
		badRequest(w, r, "secret is required")
		return
	}
	state, userID := s.pairs.collect(in.Secret)
	switch state {
	case pairWaiting:
		writeJSON(w, http.StatusAccepted, map[string]string{"status": "waiting"})
		return
	case pairDenied:
		writeError(w, r, http.StatusForbidden, "code_refused", "o pedido foi recusado no celular")
		return
	case pairGone:
		writeError(w, r, http.StatusGone, "code_expired", "o código expirou")
		return
	}
	ctx := r.Context()
	u, err := s.Store.GetUserByID(ctx, userID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	event := &store.LoginEvent{UserID: u.ID, Email: u.Email, OK: true, Reason: "codigo_tv", IP: s.clientIP(r), UserAgent: r.UserAgent()}
	if u.Disabled {
		event.OK, event.Reason = false, "conta_bloqueada"
		_ = s.Store.RecordLogin(context.WithoutCancel(ctx), event)
		s.fail(w, r, auth.ErrAccountDisabled)
		return
	}
	pair, err := s.Auth.Issue(s.clientCtx(r), u, r.UserAgent())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	_ = s.Store.RecordLogin(context.WithoutCancel(ctx), event)
	writeJSON(w, http.StatusOK, pair)
}

func (s *Server) pairNotFound(w http.ResponseWriter, r *http.Request) {
	writeError(w, r, http.StatusNotFound, "code_not_found", "Código não encontrado ou vencido. Confira o que está na TV.")
}

func (s *Server) handlePairInfo(w http.ResponseWriter, r *http.Request) {
	p, ok := s.pairs.find(r.PathValue("code"))
	if !ok {
		s.pairNotFound(w, r)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"code": p.code, "device": p.device, "sameNetwork": p.ip == s.clientIP(r),
		"expiresIn": int(time.Until(p.expires).Seconds()),
	})
}

func (s *Server) handlePairAnswer(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Allow bool `json:"allow"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	userID := ""
	if in.Allow {
		userID = principal(r).UserID
	}
	if !s.pairs.answer(r.PathValue("code"), userID) {
		s.pairNotFound(w, r)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
