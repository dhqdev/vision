package telegram

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/dhqdev/vision/backend/internal/store"
)

const (
	goodToken = "123456789:AAEhBOweik6ad9r_QXMENQjcrGbqCr4K-ww"
	goodHash  = "0123456789abcdef0123456789abcdef"
)

// fakeBotAPI answers getMe/getChat/getChatMember like Telegram, for one token.
func fakeBotAPI(t *testing.T, memberStatus string, canPost bool) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token, method, _ := strings.Cut(strings.TrimPrefix(r.URL.Path, "/bot"), "/")
		var in map[string]any
		_ = json.NewDecoder(r.Body).Decode(&in)
		w.Header().Set("Content-Type", "application/json")
		if token != goodToken {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = io.WriteString(w, `{"ok":false,"error_code":401,"description":"Unauthorized"}`)
			return
		}
		switch method {
		case "getMe":
			_, _ = io.WriteString(w, `{"ok":true,"result":{"id":123456789,"is_bot":true,"username":"vision_arquivo_bot"}}`)
		case "getChat":
			if in["chat_id"] != "-1009876543210" {
				w.WriteHeader(http.StatusBadRequest)
				_, _ = io.WriteString(w, `{"ok":false,"description":"Bad Request: chat not found"}`)
				return
			}
			_, _ = io.WriteString(w, `{"ok":true,"result":{"id":-1009876543210,"type":"channel","title":"Vision acervo"}}`)
		case "getChatMember":
			raw, _ := json.Marshal(map[string]any{"ok": true, "result": map[string]any{"status": memberStatus, "can_post_messages": canPost, "can_delete_messages": true}})
			_, _ = w.Write(raw)
		case "getUpdates":
			<-r.Context().Done()
		default:
			_, _ = io.WriteString(w, `{"ok":true,"result":true}`)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

type factoryLog struct {
	mu    sync.Mutex
	built []Credentials
}

func (f *factoryLog) make(c Credentials) (Client, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.built = append(f.built, c)
	return newFake(), nil
}

func newUnconfigured(t *testing.T, api string) (*Service, *store.Store, *factoryLog) {
	t.Helper()
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	s := New(Config{MaxBytes: 1 << 20, TempDir: t.TempDir()}, st, nil, nil, slog.New(slog.NewTextHandler(io.Discard, nil)))
	s.botAPI = api
	s.watchingNow = func(context.Context) bool { return false }
	fl := &factoryLog{}
	s.SetFactory(fl.make)
	t.Cleanup(s.Close)
	return s, st, fl
}

func ptr[T any](v T) *T { return &v }

func TestCredentialsFromPanel(t *testing.T) {
	api := fakeBotAPI(t, "administrator", true)
	s, st, fl := newUnconfigured(t, api.URL)
	ctx := context.Background()

	// Nothing in the stack, nothing saved: off, listing what is missing.
	if err := s.Boot(ctx, Credentials{}); err != nil {
		t.Fatal(err)
	}
	if s.Configured() || len(s.conf().Missing) != 4 || s.CredentialsView(ctx).Source != "" {
		t.Fatalf("expected unconfigured, got %+v", s.CredentialsView(ctx))
	}

	in := CredentialsInput{BotToken: ptr(goodToken), ChannelID: ptr("-1009876543210"), APIID: ptr(12345), APIHash: ptr(goodHash)}

	// Bad inputs are explained and nothing is saved.
	for _, tc := range []struct {
		name string
		mod  func(c *CredentialsInput)
		want string
	}{
		{"token format", func(c *CredentialsInput) { c.BotToken = ptr("abc") }, "formato"},
		{"token refused", func(c *CredentialsInput) { c.BotToken = ptr("123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA") }, "não aceitou o token"},
		{"channel", func(c *CredentialsInput) { c.ChannelID = ptr("-1001111111111") }, "não encontrou o canal"},
		{"hash", func(c *CredentialsInput) { c.APIHash = ptr("curto") }, "api_hash"},
	} {
		bad := in
		tc.mod(&bad)
		err := s.SaveCredentials(ctx, bad)
		var inv *ErrInvalid
		if !errors.As(err, &inv) || !strings.Contains(inv.Msg, tc.want) {
			t.Fatalf("%s: got %v, want %q", tc.name, err, tc.want)
		}
		if strings.Contains(err.Error(), "AAAAAAAA") {
			t.Fatalf("%s: token leaked in %q", tc.name, err)
		}
	}
	if s.Configured() {
		t.Fatal("bad credentials must not connect")
	}

	// Good ones connect right away, without a restart.
	if err := s.SaveCredentials(ctx, in); err != nil {
		t.Fatal(err)
	}
	if !s.Configured() || len(fl.built) != 1 || fl.built[0].APIID != 12345 {
		t.Fatalf("expected connected, built=%+v", fl.built)
	}
	v := s.CredentialsView(ctx)
	if v.Source != SourcePanel || v.BotName != "@vision_arquivo_bot" || v.ChannelTitle != "Vision acervo" || !v.APIHashSet || v.APIID != 12345 {
		t.Fatalf("view %+v", v)
	}
	if v.BotTokenHint != "123456789:••••K-ww" {
		t.Fatalf("hint %q", v.BotTokenHint)
	}
	raw, _ := json.Marshal(v)
	if strings.Contains(string(raw), goodHash) || strings.Contains(string(raw), "AAEhBOweik6") {
		t.Fatalf("secrets leaked in the view: %s", raw)
	}

	// Saved in the panel wins over the stack on the next start.
	s2 := New(Config{TempDir: t.TempDir()}, st, nil, nil, slog.New(slog.NewTextHandler(io.Discard, nil)))
	s2.botAPI = api.URL
	fl2 := &factoryLog{}
	s2.SetFactory(fl2.make)
	t.Cleanup(s2.Close)
	if err := s2.Boot(ctx, Credentials{BotToken: "999:stack", ChannelID: "-100555", APIID: 1, APIHash: "x"}); err != nil {
		t.Fatal(err)
	}
	if len(fl2.built) != 1 || fl2.built[0].BotToken != goodToken || s2.CredentialsView(ctx).Source != SourcePanel {
		t.Fatalf("panel credentials should win, built=%+v", fl2.built)
	}

	// Empty fields keep the current value (only the api_id changes).
	if err := s.SaveCredentials(ctx, CredentialsInput{APIID: ptr(777)}); err != nil {
		t.Fatal(err)
	}
	if c := s.conf(); c.APIID != 777 || c.BotToken != goodToken || c.APIHash != goodHash {
		t.Fatalf("partial update lost values: %+v", c)
	}

	// Clear disconnects.
	if err := s.SaveCredentials(ctx, CredentialsInput{Clear: true}); err != nil {
		t.Fatal(err)
	}
	if s.Configured() || s.CredentialsView(ctx).BotTokenHint != "" {
		t.Fatal("clear should disconnect")
	}
}

func TestCredentialsFromStack(t *testing.T) {
	api := fakeBotAPI(t, "administrator", true)
	s, _, fl := newUnconfigured(t, api.URL)
	ctx := context.Background()
	if err := s.Boot(ctx, Credentials{BotToken: goodToken, ChannelID: "-1009876543210", APIID: 1, APIHash: goodHash}); err != nil {
		t.Fatal(err)
	}
	if !s.Configured() || len(fl.built) != 1 || s.CredentialsView(ctx).Source != SourceStack {
		t.Fatal("stack credentials should be used until the panel saves its own")
	}
}

func TestCredentialsNeedAdmin(t *testing.T) {
	for _, tc := range []struct {
		status string
		post   bool
		want   string
	}{{"member", false, "administrador"}, {"administrator", false, "publicar"}} {
		api := fakeBotAPI(t, tc.status, tc.post)
		s, _, _ := newUnconfigured(t, api.URL)
		err := s.SaveCredentials(context.Background(), CredentialsInput{BotToken: ptr(goodToken), ChannelID: ptr("-1009876543210"), APIID: ptr(1), APIHash: ptr(goodHash)})
		if err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Fatalf("%s: got %v", tc.status, err)
		}
	}
}
