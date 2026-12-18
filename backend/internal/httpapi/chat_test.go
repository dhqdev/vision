package httpapi

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/store"
)

type chatMsg struct {
	ID         int64  `json:"id"`
	UserID     string `json:"userId"`
	From       string `json:"from"`
	Text       string `json:"text"`
	Deleted    bool   `json:"deleted"`
	LocalID    string `json:"localId"`
	Attachment *struct {
		ID   int64  `json:"id"`
		Mime string `json:"mime"`
		Name string `json:"name"`
		Size int64  `json:"size"`
	} `json:"attachment"`
}

// sseReader reads the JSON events of GET /api/chat/events.
type sseReader struct {
	t      *testing.T
	events chan map[string]any
	cancel context.CancelFunc
}

func (a *testAPI) chatEvents(token string) *sseReader {
	a.t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, a.srv.URL+"/api/chat/events", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		cancel()
		a.t.Fatal(err)
	}
	if resp.StatusCode != 200 || !strings.HasPrefix(resp.Header.Get("Content-Type"), "text/event-stream") {
		cancel()
		a.t.Fatalf("events: status %d, type %q", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	r := &sseReader{t: a.t, events: make(chan map[string]any, 64), cancel: cancel}
	go func() {
		defer resp.Body.Close()
		sc := bufio.NewScanner(resp.Body)
		for sc.Scan() {
			line := sc.Text()
			if !strings.HasPrefix(line, "data: ") {
				continue
			}
			var ev map[string]any
			if json.Unmarshal([]byte(line[6:]), &ev) == nil {
				r.events <- ev
			}
		}
		close(r.events)
	}()
	a.t.Cleanup(cancel)
	return r
}

// next waits for the next event of the given type, skipping the others.
func (r *sseReader) next(typ string) map[string]any {
	r.t.Helper()
	timeout := time.After(3 * time.Second)
	for {
		select {
		case ev, ok := <-r.events:
			if !ok {
				r.t.Fatalf("event stream closed waiting for %q", typ)
			}
			if ev["type"] == typ {
				return ev
			}
		case <-timeout:
			r.t.Fatalf("no %q event", typ)
		}
	}
}

func (a *testAPI) upload(path, token, ctype, name string, data []byte, want int, out any) {
	a.t.Helper()
	req, _ := http.NewRequest(http.MethodPost, a.srv.URL+path, bytes.NewReader(data))
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", ctype)
	req.Header.Set("X-File-Name", name)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		a.t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != want {
		a.t.Fatalf("upload %s: status %d want %d: %s", path, resp.StatusCode, want, raw)
	}
	if out != nil {
		if err := json.Unmarshal(raw, out); err != nil {
			a.t.Fatal(err)
		}
	}
}

func TestChat(t *testing.T) {
	api := newTestAPI(t, nil, true)
	var admin, user, other tokenResp
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "suporte@example.com", "password": "senha-forte-123", "name": "Suporte"}, 201, &admin)
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "cliente@example.com", "password": "senha-forte-123", "name": "Cliente"}, 201, &user)
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "outro@example.com", "password": "senha-forte-123", "name": "Outro"}, 201, &other)
	if admin.User.Role != store.RoleAdmin || user.User.Role != store.RoleUser {
		t.Fatalf("roles: %s %s", admin.User.Role, user.User.Role)
	}
	at, ut, ot := admin.AccessToken, user.AccessToken, other.AccessToken
	uid := user.User.ID

	// Empty conversation; regular users cannot reach the inbox.
	var page struct {
		Messages      []chatMsg `json:"messages"`
		HasMore       bool      `json:"hasMore"`
		Unread        int       `json:"unread"`
		SupportOnline bool      `json:"supportOnline"`
		ReadBySupport int64     `json:"readBySupportUntil"`
		ReadByUser    int64     `json:"readByUserUntil"`
	}
	api.do("GET", "/api/chat", ut, nil, 200, &page)
	if len(page.Messages) != 0 || page.SupportOnline {
		t.Fatalf("empty chat = %+v", page)
	}
	api.do("GET", "/api/admin/chat/conversations", ut, nil, 403, nil)
	api.do("GET", "/api/chat", "", nil, 401, nil)

	// Live events: the support opens the app, the user sees it online.
	userEv := api.chatEvents(ut)
	if hello := userEv.next("hello"); hello["supportOnline"] != false {
		t.Fatalf("hello = %v", hello)
	}
	adminEv := api.chatEvents(at)
	adminEv.next("hello")
	if ev := userEv.next("presence"); ev["supportOnline"] != true {
		t.Fatalf("presence = %v", ev)
	}

	// The user writes; the support gets it at once.
	api.do("POST", "/api/chat/messages", ut, map[string]string{"text": "   "}, 400, nil)
	var sent struct {
		Message chatMsg `json:"message"`
	}
	api.do("POST", "/api/chat/messages", ut, map[string]string{"text": " Olá, preciso de ajuda \r\n", "localId": "l1"}, 201, &sent)
	if sent.Message.Text != "Olá, preciso de ajuda" || sent.Message.From != "user" || sent.Message.UserID != uid {
		t.Fatalf("sent = %+v", sent.Message)
	}
	ev := adminEv.next("admin-message")
	if ev["userId"] != uid || ev["message"].(map[string]any)["text"] != "Olá, preciso de ajuda" {
		t.Fatalf("admin-message = %v", ev)
	}
	userEv.next("message")
	// Retrying with the same localId returns the same message.
	var again struct {
		Message chatMsg `json:"message"`
	}
	api.do("POST", "/api/chat/messages", ut, map[string]string{"text": "Olá, preciso de ajuda", "localId": "l1"}, 200, &again)
	if again.Message.ID != sent.Message.ID {
		t.Fatalf("duplicate localId created %d", again.Message.ID)
	}

	// Inbox and summary for the support.
	var inbox struct {
		Conversations []store.ChatInboxItem `json:"conversations"`
		Unread        int                   `json:"unread"`
	}
	api.do("GET", "/api/admin/chat/conversations", at, nil, 200, &inbox)
	if len(inbox.Conversations) != 1 || inbox.Unread != 1 || inbox.Conversations[0].Unread != 1 ||
		inbox.Conversations[0].Preview != "Olá, preciso de ajuda" || !inbox.Conversations[0].Online || inbox.Conversations[0].Name != "Cliente" {
		t.Fatalf("inbox = %+v", inbox)
	}
	api.do("GET", "/api/admin/chat/conversations?q=ninguem", at, nil, 200, &inbox)
	if len(inbox.Conversations) != 0 {
		t.Fatalf("filtered inbox = %+v", inbox)
	}
	var sum struct {
		Unread  int  `json:"unread"`
		Support bool `json:"support"`
	}
	api.do("GET", "/api/chat/summary", at, nil, 200, &sum)
	if !sum.Support || sum.Unread != 1 {
		t.Fatalf("admin summary = %+v", sum)
	}
	api.do("GET", "/api/admin/chat/"+admin.User.ID, at, nil, 400, nil) // own account
	api.do("GET", "/api/admin/chat/nope", at, nil, 404, nil)

	// Typing and reading go both ways.
	api.do("POST", "/api/chat/typing", ut, nil, 200, nil)
	if ev := adminEv.next("admin-typing"); ev["userId"] != uid {
		t.Fatalf("admin-typing = %v", ev)
	}
	api.do("POST", "/api/admin/chat/"+uid+"/typing", at, nil, 200, nil)
	userEv.next("typing")
	api.do("POST", "/api/admin/chat/"+uid+"/read", at, map[string]int{"until": 0}, 200, nil)
	if ev := userEv.next("read"); int64(ev["until"].(float64)) != sent.Message.ID {
		t.Fatalf("read = %v", ev)
	}

	// The support answers with a photo.
	png := append([]byte("\x89PNG\r\n\x1a\n"), bytes.Repeat([]byte{1}, 100)...)
	var up struct {
		Attachment struct {
			ID   int64  `json:"id"`
			Mime string `json:"mime"`
			Name string `json:"name"`
			Size int64  `json:"size"`
		} `json:"attachment"`
	}
	api.upload("/api/admin/chat/"+uid+"/attachments", at, "image/png", "captura%20de%20tela.png", png, 201, &up)
	if up.Attachment.Mime != "image/png" || up.Attachment.Name != "captura de tela.png" || up.Attachment.Size != int64(len(png)) {
		t.Fatalf("upload = %+v", up)
	}
	// The user cannot send the support's upload as their own.
	api.do("POST", "/api/chat/messages", ut, map[string]any{"attachmentId": up.Attachment.ID}, 400, nil)
	var reply struct {
		Message chatMsg `json:"message"`
	}
	api.do("POST", "/api/admin/chat/"+uid+"/messages", at, map[string]any{"text": "Veja a imagem", "attachmentId": up.Attachment.ID}, 201, &reply)
	if reply.Message.From != "support" || reply.Message.Attachment == nil || reply.Message.Attachment.ID != up.Attachment.ID {
		t.Fatalf("reply = %+v", reply.Message)
	}
	if ev := userEv.next("message"); ev["message"].(map[string]any)["from"] != "support" {
		t.Fatalf("user message event = %v", ev)
	}
	// An attachment is used only once.
	api.do("POST", "/api/admin/chat/"+uid+"/messages", at, map[string]any{"attachmentId": up.Attachment.ID}, 400, nil)

	api.do("GET", "/api/chat/summary", ut, nil, 200, &sum)
	if sum.Unread != 1 || sum.Support {
		t.Fatalf("user summary = %+v", sum)
	}
	api.do("GET", "/api/chat", ut, nil, 200, &page)
	if len(page.Messages) != 2 || page.Unread != 1 || page.ReadBySupport != reply.Message.ID || !page.SupportOnline {
		t.Fatalf("page = %+v", page)
	}

	// Files: only the owner (or the support) can download them.
	_, body, hdr := api.get("/api/chat/attachments/"+itoa(up.Attachment.ID), ut, 200)
	if !bytes.Equal(body, png) || hdr.Get("Content-Type") != "image/png" || !strings.Contains(hdr.Get("Content-Security-Policy"), "sandbox") {
		t.Fatalf("download: %q %v", hdr.Get("Content-Type"), hdr)
	}
	api.get("/api/chat/attachments/"+itoa(up.Attachment.ID), ot, 404)
	api.get("/api/admin/chat/attachments/"+itoa(up.Attachment.ID), at, 200)

	// A spoofed type is served as a download, never inline.
	var fake struct {
		Attachment struct {
			ID   int64  `json:"id"`
			Mime string `json:"mime"`
		} `json:"attachment"`
	}
	api.upload("/api/chat/attachments", ut, "image/png", "x.png", []byte("<script>alert(1)</script>"), 201, &fake)
	if fake.Attachment.Mime != "application/octet-stream" {
		t.Fatalf("spoofed mime = %q", fake.Attachment.Mime)
	}
	api.upload("/api/chat/attachments", ut, "text/html", "x.html", []byte("<b>oi</b>"), 201, &fake)
	_, _, hdr = api.get("/api/chat/attachments/"+itoa(fake.Attachment.ID), ut, 200)
	if hdr.Get("Content-Type") != "application/octet-stream" || !strings.HasPrefix(hdr.Get("Content-Disposition"), "attachment") {
		t.Fatalf("html served as %q %q", hdr.Get("Content-Type"), hdr.Get("Content-Disposition"))
	}
	api.upload("/api/chat/attachments", ut, "image/png", "vazio.png", nil, 400, nil)

	// Bigger than the normal body limit, but within the chat limit.
	big := bytes.Repeat([]byte("a"), 3<<20)
	api.upload("/api/chat/attachments", ut, "application/zip", "grande.zip", big, 201, nil)
	api.upload("/api/chat/attachments", ut, "application/zip", "enorme.zip", bytes.Repeat([]byte("a"), chatMaxAttachment+1), 413, nil)

	// The user reads; the support sees the ticks.
	api.do("POST", "/api/chat/read", ut, map[string]int{"until": 999999}, 200, nil)
	ev = adminEv.next("admin-read")
	if ev["who"] == "support" { // the support's own read, earlier
		ev = adminEv.next("admin-read")
	}
	if ev["who"] != "user" || int64(ev["until"].(float64)) != reply.Message.ID {
		t.Fatalf("admin-read = %v", ev)
	}
	api.do("GET", "/api/chat/summary", ut, nil, 200, &sum)
	if sum.Unread != 0 {
		t.Fatalf("unread after read = %d", sum.Unread)
	}

	// Deleting: own messages only.
	api.do("DELETE", "/api/chat/messages/"+itoa(reply.Message.ID), ut, nil, 404, nil)
	api.do("DELETE", "/api/chat/messages/"+itoa(sent.Message.ID), ot, nil, 404, nil)
	var del struct {
		Message chatMsg `json:"message"`
	}
	api.do("DELETE", "/api/chat/messages/"+itoa(sent.Message.ID), ut, nil, 200, &del)
	if !del.Message.Deleted || del.Message.Text != "" {
		t.Fatalf("deleted = %+v", del.Message)
	}
	if ev := adminEv.next("admin-message"); ev["message"].(map[string]any)["deleted"] != true {
		t.Fatalf("delete event = %v", ev)
	}
	api.do("DELETE", "/api/admin/chat/messages/"+itoa(sent.Message.ID), at, nil, 404, nil)
	api.do("DELETE", "/api/admin/chat/messages/"+itoa(reply.Message.ID), at, nil, 200, &del)
	api.get("/api/admin/chat/attachments/"+itoa(up.Attachment.ID), at, 404) // the file went with it

	// Pagination.
	for i := 0; i < 5; i++ {
		api.do("POST", "/api/admin/chat/"+uid+"/messages", at, map[string]string{"text": "msg " + itoa(int64(i))}, 201, nil)
	}
	api.do("GET", "/api/chat?limit=3", ut, nil, 200, &page)
	if len(page.Messages) != 3 || !page.HasMore || page.Messages[2].Text != "msg 4" {
		t.Fatalf("page 1 = %+v", page)
	}
	first := page.Messages[0].ID
	page.Messages = nil
	api.do("GET", "/api/chat?limit=3&before="+itoa(first), ut, nil, 200, &page)
	if len(page.Messages) != 3 || !page.HasMore || !page.Messages[0].Deleted || page.Messages[0].From != "support" {
		t.Fatalf("page 2 = %+v", page)
	}
	page.Messages = nil
	api.do("GET", "/api/chat?after="+itoa(first), ut, nil, 200, &page)
	if len(page.Messages) != 2 {
		t.Fatalf("after = %+v", page)
	}

	// The support goes away.
	adminEv.cancel()
	if ev := userEv.next("presence"); ev["supportOnline"] != false {
		t.Fatalf("presence after leaving = %v", ev)
	}

	// Rate limit for users.
	for i := 0; i < chatMaxPerMinute; i++ {
		api.do("POST", "/api/chat/messages", ot, map[string]string{"text": "spam"}, 201, nil)
	}
	api.do("POST", "/api/chat/messages", ot, map[string]string{"text": "spam"}, 429, nil)

	// Deleting the account removes the conversation.
	if err := api.store.DeleteUser(context.Background(), other.User.ID); err != nil {
		t.Fatal(err)
	}
	api.do("GET", "/api/admin/chat/conversations", at, nil, 200, &inbox)
	for _, c := range inbox.Conversations {
		if c.UserID == other.User.ID {
			t.Fatal("deleted user still in the inbox")
		}
	}
}

func itoa(n int64) string {
	b, _ := json.Marshal(n)
	return string(b)
}
