package httpapi

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/auth"
)

// The whole path: the TV waits, the phone sees it, sends the film, follows it
// and controls it; another account sees nothing.
func TestRemoteTV(t *testing.T) {
	api := newTestAPI(t, nil, true)
	var ana, bia auth.TokenPair
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "ana@example.com", "password": "senha-da-ana-1"}, 201, &ana)
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "bia@example.com", "password": "senha-da-bia-1"}, 201, &bia)

	const tv = "tv-da-sala-1"
	var none struct{ TVs []remoteView }
	api.do("GET", "/api/remote/tvs", ana.AccessToken, nil, 200, &none)
	if len(none.TVs) != 0 {
		t.Fatalf("tvs = %+v", none.TVs)
	}
	api.do("GET", "/api/remote/tvs/"+tv, ana.AccessToken, nil, 404, nil)
	api.do("POST", "/api/remote/tvs/"+tv, ana.AccessToken, map[string]any{"type": "pause"}, 404, nil)
	api.do("POST", "/api/remote/tv", "", map[string]any{"id": tv}, 401, nil)
	api.do("POST", "/api/remote/tv", ana.AccessToken, map[string]any{"id": "x"}, 400, nil)
	api.do("POST", "/api/remote/tv", ana.AccessToken, map[string]any{"id": tv, "state": []int{1}}, 400, nil)

	type answer struct {
		Commands []remoteCommand
		Followed bool
	}
	got := make(chan remoteCommand, 10)
	stop := make(chan struct{})
	done := make(chan struct{})
	go func() { // the TV
		defer close(done)
		after := int64(0)
		for {
			var a answer
			api.do("POST", "/api/remote/tv", ana.AccessToken, map[string]any{"id": tv, "name": "Sala", "after": after}, 200, &a)
			for _, c := range a.Commands {
				after = c.N
				got <- c
			}
			select {
			case <-stop:
				if len(a.Commands) == 0 {
					return
				}
			default:
			}
		}
	}()
	list := none
	for i := 0; i < 100 && len(list.TVs) == 0; i++ {
		time.Sleep(20 * time.Millisecond)
		api.do("GET", "/api/remote/tvs", ana.AccessToken, nil, 200, &list)
	}
	if len(list.TVs) != 1 || list.TVs[0].Name != "Sala" || list.TVs[0].ID != tv {
		t.Fatalf("tvs = %+v", list.TVs)
	}
	api.do("GET", "/api/remote/tvs", bia.AccessToken, nil, 200, &none)
	if len(none.TVs) != 0 {
		t.Fatal("another account sees the TV")
	}
	api.do("POST", "/api/remote/tvs/"+tv, bia.AccessToken, map[string]any{"type": "stop"}, 404, nil)
	for _, bad := range []map[string]any{{"type": "format"}, {"type": "play"}, {"type": "play", "play": "x"}, {"type": "seek", "position": -1}} {
		api.do("POST", "/api/remote/tvs/"+tv, ana.AccessToken, bad, 400, nil)
	}

	var r struct{ Taken bool }
	api.do("POST", "/api/remote/tvs/"+tv, ana.AccessToken, map[string]any{"type": "play", "position": 61.5, "profile": bia.User.ID, "play": map[string]string{"id": "tt1"}}, 200, &r)
	c := <-got
	if !r.Taken || c.Type != "play" || c.Position != 61.5 || c.Profile != ana.User.ID || string(c.Play) != `{"id":"tt1"}` {
		t.Fatalf("taken = %v, command = %+v", r.Taken, c)
	}

	// What the TV plays reaches the phone that waits for it.
	var v remoteView
	api.do("GET", "/api/remote/tvs/"+tv, ana.AccessToken, nil, 200, &v)
	next := make(chan remoteView, 1)
	go func() {
		var v2 remoteView
		api.do("GET", "/api/remote/tvs/"+tv+"?rev="+json.Number(jsonInt(v.Rev)).String(), ana.AccessToken, nil, 200, &v2)
		next <- v2
	}()
	time.Sleep(50 * time.Millisecond)
	var f struct{ Followed bool }
	api.do("POST", "/api/remote/tv/state", ana.AccessToken, map[string]any{"id": tv, "state": map[string]any{"name": "Filme", "position": 62}}, 200, &f)
	select {
	case v = <-next:
	case <-time.After(5 * time.Second):
		t.Fatal("the phone did not get the news")
	}
	if !f.Followed || string(v.State) != `{"name":"Filme","position":62}` {
		t.Fatalf("followed = %v, view = %+v", f.Followed, v)
	}

	close(stop)
	api.do("POST", "/api/remote/tvs/"+tv, ana.AccessToken, map[string]any{"type": "pause"}, 200, nil)
	api.do("POST", "/api/remote/tv/state", ana.AccessToken, map[string]any{"id": tv, "left": true}, 204, nil)
	<-done // the waiting request ends with it
	api.do("GET", "/api/remote/tvs/"+tv, ana.AccessToken, nil, 404, nil)
}

func jsonInt(n int64) string { b, _ := json.Marshal(n); return string(b) }

func TestRemoteHubTimes(t *testing.T) {
	h := newRemoteHub(nil)
	now := time.Now()
	h.now = func() time.Time { return now }
	ctx := context.Background()
	poll := func(id string, after int64) []remoteCommand {
		cmds, _, ok := h.poll(ctx, "ana", remotePoll{ID: id, Name: id, After: after}, 0)
		if !ok {
			t.Fatal("refused")
		}
		return cmds
	}
	poll("tv1", 0)
	// Not taken: the phone knows, and the film does not start later.
	if there, taken := h.send(ctx, "ana", "tv1", remoteCommand{Type: "play"}, 0); !there || taken {
		t.Fatalf("there = %v, taken = %v", there, taken)
	}
	if c := poll("tv1", 0); len(c) != 0 {
		t.Fatalf("commands = %+v", c)
	}
	// The same command comes again until the TV says it has it.
	h.mu.Lock()
	tv := h.tvs["ana"]["tv1"]
	tv.queue = append(tv.queue, remoteCommand{N: tv.last + 1, Type: "pause", at: now})
	n := tv.last + 1
	h.mu.Unlock()
	if c := poll("tv1", 0); len(c) != 1 || c[0].N != n {
		t.Fatalf("commands = %+v", c)
	}
	if c := poll("tv1", 0); len(c) != 1 {
		t.Fatalf("commands = %+v", c)
	}
	if c := poll("tv1", n); len(c) != 0 {
		t.Fatalf("commands = %+v", c)
	}
	// A TV that stopped asking is not there.
	now = now.Add(remoteGap + time.Second)
	if l := h.list("ana"); len(l) != 0 {
		t.Fatalf("list = %+v", l)
	}
	if there, _ := h.send(ctx, "ana", "tv1", remoteCommand{Type: "pause"}, 0); there {
		t.Fatal("sent to a TV that left")
	}
	// One whose connection closed leaves at once.
	gone, cancel := context.WithCancel(ctx)
	cancel()
	h.poll(gone, "ana", remotePoll{ID: "tv2", Name: "tv2"}, time.Minute)
	if l := h.list("ana"); len(l) != 0 {
		t.Fatalf("list = %+v", l)
	}
	// An account does not fill the memory, and the TVs that left are forgotten.
	for i := 0; i < remoteMaxTVs+5; i++ {
		poll("tv-"+jsonInt(int64(i)), 0)
	}
	if n := len(h.tvs["ana"]); n != remoteMaxTVs {
		t.Fatalf("%d TVs", n)
	}
	now = now.Add(remoteForget + 2*time.Minute)
	h.list("bia")
	if len(h.tvs) != 0 {
		t.Fatalf("still %d accounts", len(h.tvs))
	}
}

// An update does not wait for the requests the TVs and the phones keep open.
func TestRemoteHubStopping(t *testing.T) {
	stopping := make(chan struct{})
	h := newRemoteHub(stopping)
	done := make(chan struct{})
	go func() {
		h.poll(context.Background(), "ana", remotePoll{ID: "tv1", Name: "tv1"}, time.Minute)
		close(done)
	}()
	close(stopping)
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("still waiting")
	}
}
