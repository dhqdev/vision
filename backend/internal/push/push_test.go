package push

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/crypto/hkdf"

	"github.com/dhqdev/vision/backend/internal/store"
)

// phone is a fake push service plus the device behind it: it decrypts what
// arrives as a browser does (RFC 8291).
type phone struct {
	t      *testing.T
	srv    *httptest.Server
	key    *ecdh.PrivateKey
	auth   []byte
	mu     sync.Mutex
	status int
	got    []Message
	header http.Header
}

func newPhone(t *testing.T) *phone {
	t.Helper()
	key, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	p := &phone{t: t, key: key, auth: make([]byte, 16), status: http.StatusCreated}
	_, _ = rand.Read(p.auth)
	p.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		p.mu.Lock()
		defer p.mu.Unlock()
		p.header = r.Header.Clone()
		if p.status < 300 {
			p.got = append(p.got, p.open(body))
		}
		w.WriteHeader(p.status)
	}))
	t.Cleanup(p.srv.Close)
	return p
}

func (p *phone) open(body []byte) Message {
	salt, idLen := body[:16], int(body[20])
	server, text := body[21:21+idLen], body[21+idLen:]
	pub, err := ecdh.P256().NewPublicKey(server)
	if err != nil {
		p.t.Error(err)
		return Message{}
	}
	shared, _ := p.key.ECDH(pub)
	read := func(secret, salt, info []byte, n int) []byte {
		out := make([]byte, n)
		_, _ = io.ReadFull(hkdf.New(sha256.New, secret, salt, info), out)
		return out
	}
	ikm := read(shared, p.auth, append(append([]byte("WebPush: info\x00"), p.key.PublicKey().Bytes()...), server...), 32)
	block, _ := aes.NewCipher(read(ikm, salt, []byte("Content-Encoding: aes128gcm\x00"), 16))
	gcm, _ := cipher.NewGCM(block)
	plain, err := gcm.Open(nil, read(ikm, salt, []byte("Content-Encoding: nonce\x00"), 12), text, nil)
	if err != nil {
		p.t.Errorf("the device cannot read the notification: %v", err)
		return Message{}
	}
	var m Message
	if err := json.Unmarshal(plain[:strings.LastIndexByte(string(plain), 2)], &m); err != nil {
		p.t.Errorf("%v: %q", err, plain)
	}
	return m
}

func (p *phone) sub(user, profile string) *store.PushSubscription {
	return &store.PushSubscription{
		Endpoint: p.srv.URL + "/device", UserID: user, ProfileID: profile,
		P256dh: base64.RawURLEncoding.EncodeToString(p.key.PublicKey().Bytes()), Auth: base64.RawURLEncoding.EncodeToString(p.auth),
	}
}

func (p *phone) take() []Message {
	p.mu.Lock()
	defer p.mu.Unlock()
	out := p.got
	p.got = nil
	return out
}

func (p *phone) answer(status int) { p.mu.Lock(); p.status = status; p.mu.Unlock() }

type fakeGuide struct{ start, end time.Time }

func (g *fakeGuide) Find(string, string, time.Time) (time.Time, time.Time, bool) {
	return g.start, g.end, !g.start.IsZero()
}

func newService(t *testing.T, guide Guide) (*Service, *store.Store, *time.Time) {
	t.Helper()
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	if err := st.CreateUser(context.Background(), &store.User{ID: "u1", Email: "u1@example.com", Name: "u1", PasswordHash: "x", Role: store.RoleUser}); err != nil {
		t.Fatal(err)
	}
	s, err := New(context.Background(), st, http.DefaultClient, guide, "https://vision.example", nil)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 9, 7, 18, 0, 0, 0, time.UTC)
	s.now = func() time.Time { return now }
	s.allow = func(*url.URL) bool { return true }
	return s, st, &now
}

func game(start time.Time) *store.Reminder {
	return &store.Reminder{
		ProfileID: "u1", ChannelType: "tv", ChannelID: "canal:sportv/1", ChannelName: "SporTV 2",
		Title: "Flamengo x Palmeiras", Start: start, End: start.Add(2 * time.Hour), MinutesBefore: 10,
	}
}

func TestReminderGoesOutOnceBeforeTheGame(t *testing.T) {
	ctx := context.Background()
	s, st, now := newService(t, nil)
	ph := newPhone(t)
	if err := s.Subscribe(ctx, ph.sub("u1", "u1")); err != nil {
		t.Fatal(err)
	}
	if err := st.SaveReminder(ctx, game(now.Add(30*time.Minute))); err != nil {
		t.Fatal(err)
	}
	tick := func() {
		t.Helper()
		if err := s.Tick(ctx); err != nil {
			t.Fatal(err)
		}
	}
	tick()
	if got := ph.take(); len(got) != 0 {
		t.Fatalf("sent 30 minutes before: %+v", got)
	}
	*now = now.Add(20 * time.Minute)
	tick()
	tick()
	got := ph.take()
	if len(got) != 1 {
		t.Fatalf("sent %d times, want 1", len(got))
	}
	m := got[0]
	if m.Title != "Flamengo x Palmeiras" || !strings.HasPrefix(m.Body, "Começa em 10 minutos · SporTV 2") {
		t.Errorf("message: %+v", m)
	}
	if m.URL != "/#/tv?canal=canal%3Asportv%2F1&nome=SporTV%202&tipo=tv" {
		t.Errorf("url: %s", m.URL)
	}
	if h := ph.header; h.Get("TTL") != "7800" || h.Get("Urgency") != "high" || !strings.HasPrefix(h.Get("Authorization"), "vapid t=") {
		t.Errorf("headers: %v", h)
	}
}

func TestReminderFollowsTheGuide(t *testing.T) {
	ctx := context.Background()
	g := &fakeGuide{}
	s, st, now := newService(t, g)
	ph := newPhone(t)
	_ = s.Subscribe(ctx, ph.sub("u1", "u1"))
	_ = st.SaveReminder(ctx, game(now.Add(5*time.Minute)))
	g.start, g.end = now.Add(65*time.Minute), now.Add(185*time.Minute) // an hour late
	_ = s.Tick(ctx)
	if got := ph.take(); len(got) != 0 {
		t.Fatalf("sent at the old time: %+v", got)
	}
	*now = now.Add(56 * time.Minute)
	_ = s.Tick(ctx)
	if got := ph.take(); len(got) != 1 || !strings.HasPrefix(got[0].Body, "Começa em 9 minutos") {
		t.Fatalf("new time: %+v", got)
	}
}

func TestReminderRetriesAndForgetsDevices(t *testing.T) {
	ctx := context.Background()
	s, st, now := newService(t, nil)
	ph := newPhone(t)
	_ = s.Subscribe(ctx, ph.sub("u1", "u1"))
	_ = st.SaveReminder(ctx, game(now.Add(5*time.Minute)))
	ph.answer(http.StatusServiceUnavailable)
	_ = s.Tick(ctx)
	ph.answer(http.StatusCreated)
	*now = now.Add(time.Minute)
	_ = s.Tick(ctx)
	if got := ph.take(); len(got) != 1 || !strings.HasPrefix(got[0].Body, "Começa em 4 minutos") {
		t.Fatalf("after the service came back: %+v", got)
	}
	ph.answer(http.StatusGone)
	if n, err := s.Notify(ctx, "u1", Message{Title: "x"}, time.Minute); n != 0 || err != nil {
		t.Fatalf("gone: %d %v", n, err)
	}
	if subs, _ := st.PushSubscriptions(ctx, "u1"); len(subs) != 0 {
		t.Errorf("the device should be forgotten: %+v", subs)
	}
}

func TestKeysAreKept(t *testing.T) {
	s, st, _ := newService(t, nil)
	again, err := New(context.Background(), st, nil, nil, "http://10.0.0.2", nil)
	if err != nil {
		t.Fatal(err)
	}
	if again.PublicKey() != s.PublicKey() || s.PublicKey() == "" {
		t.Error("the keys changed: every device would have to subscribe again")
	}
	if again.subject != fallbackSubject {
		t.Errorf("subject %q", again.subject)
	}
}

func TestOnlyKnownPushServices(t *testing.T) {
	for raw, want := range map[string]bool{
		"https://fcm.googleapis.com/fcm/send/abc":              true,
		"https://updates.push.services.mozilla.com/wpush/v2/a": true,
		"https://web.push.apple.com/QABC":                      true,
		"https://db5p.notify.windows.com/w/?token=a":           true,
		"http://fcm.googleapis.com/fcm/send/abc":               false,
		"https://fcm.googleapis.com:8443/x":                    false,
		"https://user@fcm.googleapis.com/x":                    false,
		"https://evil-push.apple.com.example/x":                false,
		"https://169.254.169.254/latest":                       false,
		"https://xpush.apple.com/":                             false,
	} {
		u, err := url.Parse(raw)
		if err != nil {
			t.Fatal(err)
		}
		if got := knownService(u); got != want {
			t.Errorf("%s: %v, want %v", raw, got, want)
		}
	}
	s, _, _ := newService(t, nil)
	ph := newPhone(t)
	bad := ph.sub("u1", "u1")
	bad.P256dh = "abc"
	if err := s.Subscribe(context.Background(), bad); err != ErrBadSubscription {
		t.Errorf("short key: %v", err)
	}
}
