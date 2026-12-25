package httpapi

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"slices"
	"sync"
	"time"
)

// "Watch on the TV": with Vision open on the TV and on the phone (same
// account), one tap on the phone makes the TV play the same title from the
// same point, and the phone becomes its remote control.
//
// The TV always keeps one request waiting (POST /api/remote/tv): having it
// open is what says the TV is there, and its answer brings the commands. The
// oldest TVs have no streaming fetch, and this works in all of them.
//
// Everything lives in memory: the API runs as a single replica and nothing
// here matters after a restart, when the TVs come back by themselves.
const (
	remoteWait    = 25 * time.Second // how long a request waits for news
	remoteGap     = 8 * time.Second  // a TV may take this long between two requests
	remoteTake    = 6 * time.Second  // how long the phone waits for the TV to take a command
	remoteFresh   = 20 * time.Second // a command nobody took leaves: no film starts minutes later
	remoteFollow  = 40 * time.Second // someone has the remote open: the TV tells its position
	remoteForget  = 2 * time.Minute  // a TV that left
	remoteMaxTVs  = 12               // per account
	remoteMaxCmds = 20               // waiting for one TV
)

// remoteCommand is what the phone asks the TV to do.
type remoteCommand struct {
	// N grows with every command, across restarts too: the TV says the last one it has.
	N    int64  `json:"n"`
	Type string `json:"type"`
	// Position is where to go (seek) or where to start (play), in seconds.
	Position float64 `json:"position,omitempty"`
	// Seconds to skip, forwards or back (skip).
	Seconds float64 `json:"seconds,omitempty"`
	// Play is what the player opens (play), as the app on the phone made it.
	Play json.RawMessage `json:"play,omitempty"`
	// Profile of who sent it: the title goes on in the list and progress of that person.
	Profile string `json:"profile,omitempty"`
	// From is the device that sent it.
	From string `json:"from,omitempty"`

	at time.Time
}

type remoteTV struct {
	id, name string
	waiting  int       // its requests open now
	seen     time.Time // when the last one ended
	queue    []remoteCommand
	last     int64 // the last command made
	taken    int64 // the last command the TV has
	state    json.RawMessage
	stateAt  time.Time
	rev      int64 // changes with everything the phone shows
	followed time.Time
	changed  chan struct{} // closed (and replaced) when something changes
}

// remoteView is a TV as the phone sees it.
type remoteView struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// State is what the TV says about what it plays; null when nothing plays.
	State json.RawMessage `json:"state"`
	// Age of the state in milliseconds, to know where the video is by now.
	Age int64 `json:"age"`
	Rev int64 `json:"rev"`
}

// remotePoll is what the TV sends with each request.
type remotePoll struct {
	ID    string          `json:"id"`
	Name  string          `json:"name"`
	After int64           `json:"after"` // the last command it has
	State json.RawMessage `json:"state"`
}

type remoteHub struct {
	// stopping closes when the server is going away: nobody waits any longer, or
	// each update would hold the site for as long as a TV has Vision open.
	stopping <-chan struct{}

	mu    sync.Mutex
	tvs   map[string]map[string]*remoteTV // account, TV
	now   func() time.Time
	swept time.Time
}

func newRemoteHub(stopping <-chan struct{}) *remoteHub {
	return &remoteHub{stopping: stopping, tvs: map[string]map[string]*remoteTV{}, now: time.Now}
}

// touch wakes everyone waiting for news of the TV. Callers hold h.mu.
func (t *remoteTV) touch() {
	close(t.changed)
	t.changed = make(chan struct{})
}

func (h *remoteHub) online(t *remoteTV) bool {
	return t.waiting > 0 || h.now().Sub(t.seen) < remoteGap
}

// find returns a TV that is there. Callers hold h.mu.
func (h *remoteHub) find(user, id string) *remoteTV {
	if t := h.tvs[user][id]; t != nil && h.online(t) {
		return t
	}
	return nil
}

// sweep forgets the TVs that left long ago. Callers hold h.mu.
func (h *remoteHub) sweep() {
	now := h.now()
	if now.Sub(h.swept) < time.Minute {
		return
	}
	h.swept = now
	for user, set := range h.tvs {
		for id, t := range set {
			if !h.online(t) && now.Sub(t.seen) > remoteForget {
				delete(set, id)
			}
		}
		if len(set) == 0 {
			delete(h.tvs, user)
		}
	}
}

// register finds the TV of a request, or makes it. Callers hold h.mu.
func (h *remoteHub) register(user, id string) *remoteTV {
	h.sweep()
	set := h.tvs[user]
	if set == nil {
		set = map[string]*remoteTV{}
		h.tvs[user] = set
	}
	t := set[id]
	if t == nil {
		if len(set) >= remoteMaxTVs { // the one that left first gives its place
			var oldest *remoteTV
			for _, o := range set {
				if o.waiting == 0 && (oldest == nil || o.seen.Before(oldest.seen)) {
					oldest = o
				}
			}
			if oldest == nil {
				return nil
			}
			delete(set, oldest.id)
		}
		t = &remoteTV{id: id, changed: make(chan struct{})}
		set[id] = t
	}
	return t
}

// setState keeps what the TV says about what it plays. Callers hold h.mu.
func (h *remoteHub) setState(t *remoteTV, state json.RawMessage) {
	if len(state) == 0 || bytes.Equal(state, []byte("null")) {
		state = nil
	}
	if state == nil && t.state == nil {
		return
	}
	t.state, t.stateAt = state, h.now()
	t.rev++
	t.touch()
}

// expire drops the commands the TV has and the ones it did not take in time.
// Callers hold h.mu.
func (h *remoteHub) expire(t *remoteTV) {
	now := h.now()
	t.queue = slices.DeleteFunc(t.queue, func(c remoteCommand) bool {
		return c.N <= t.taken || now.Sub(c.at) > remoteFresh
	})
}

// wait blocks until check (called with h.mu held) says so, the time is up or
// the request ends.
func (h *remoteHub) wait(ctx context.Context, t *remoteTV, d time.Duration, check func() bool) bool {
	timer := time.NewTimer(d)
	defer timer.Stop()
	// A TV that went dark changes nothing by itself: look again now and then.
	tick := time.NewTicker(2 * time.Second)
	defer tick.Stop()
	for {
		h.mu.Lock()
		ok, changed := check(), t.changed
		h.mu.Unlock()
		if ok {
			return true
		}
		select {
		case <-changed:
		case <-tick.C:
		case <-timer.C:
			return false
		case <-ctx.Done():
			return false
		case <-h.stopping:
			return false
		}
	}
}

// poll is the TV's waiting request: it returns when there are commands, when
// someone opens the remote (followed) or when the time is up. ok is false
// when the account has too many TVs open.
func (h *remoteHub) poll(ctx context.Context, user string, in remotePoll, d time.Duration) (cmds []remoteCommand, followed, ok bool) {
	h.mu.Lock()
	t := h.register(user, in.ID)
	if t == nil {
		h.mu.Unlock()
		return nil, false, false
	}
	wasThere := h.online(t)
	t.waiting++
	if t.name != in.Name || !wasThere {
		t.name = in.Name
		t.rev++
	}
	if in.After > t.taken {
		t.taken = in.After
	}
	h.expire(t)
	h.setState(t, in.State)
	was := h.now().Before(t.followed)
	t.touch()
	h.mu.Unlock()

	h.wait(ctx, t, d, func() bool {
		h.expire(t)
		cmds = slices.Clone(t.queue)
		followed = h.now().Before(t.followed)
		return len(cmds) > 0 || (followed && !was) || h.tvs[user][in.ID] != t // left
	})

	h.mu.Lock()
	t.waiting = max(0, t.waiting-1)
	t.seen = h.now()
	if ctx.Err() != nil && t.waiting == 0 { // turned off, app closed: it is not there anymore
		t.seen = time.Time{}
		t.rev++
	}
	t.touch()
	h.mu.Unlock()
	return cmds, followed, true
}

// report keeps the state of the TV between two polls (it paused, it moved...).
func (h *remoteHub) report(user, id string, state json.RawMessage) (followed, ok bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	t := h.tvs[user][id]
	if t == nil {
		return false, false
	}
	h.setState(t, state)
	return h.now().Before(t.followed), true
}

// leave takes the TV out at once (the app was closed or went to the background).
func (h *remoteHub) leave(user, id string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if t := h.tvs[user][id]; t != nil {
		delete(h.tvs[user], id)
		t.waiting, t.seen, t.state = 0, time.Time{}, nil
		t.touch()
	}
}

// view is a TV as the phone sees it. Callers hold h.mu.
func (h *remoteHub) view(t *remoteTV) remoteView {
	v := remoteView{ID: t.id, Name: t.name, State: t.state, Rev: t.rev}
	if t.state != nil {
		v.Age = h.now().Sub(t.stateAt).Milliseconds()
	}
	return v
}

// list has the TVs of the account with Vision open, by name.
func (h *remoteHub) list(user string) []remoteView {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.sweep()
	out := []remoteView{}
	for _, t := range h.tvs[user] {
		if h.online(t) {
			out = append(out, h.view(t))
		}
	}
	slices.SortFunc(out, func(a, b remoteView) int {
		return cmp.Or(cmp.Compare(a.Name, b.Name), cmp.Compare(a.ID, b.ID))
	})
	return out
}

// watch returns the TV when it is no longer as the phone knows it (rev) or
// when the time is up; ok is false when the TV is not there.
func (h *remoteHub) watch(ctx context.Context, user, id string, rev int64, d time.Duration) (v remoteView, ok bool) {
	h.mu.Lock()
	t := h.find(user, id)
	if t == nil {
		h.mu.Unlock()
		return v, false
	}
	h.follow(t)
	h.mu.Unlock()
	check := func() bool {
		ok = h.online(t)
		v = h.view(t)
		return !ok || t.rev != rev
	}
	if !h.wait(ctx, t, d, check) {
		h.mu.Lock()
		check()
		h.mu.Unlock()
	}
	return v, ok
}

// follow tells the TV that someone has the remote open. Callers hold h.mu.
func (h *remoteHub) follow(t *remoteTV) {
	now := h.now()
	was := now.Before(t.followed)
	t.followed = now.Add(remoteFollow)
	if !was {
		t.touch()
	}
}

// send gives the TV a command and waits until it has it. there is false when
// the TV is not there; a command it does not take in time is withdrawn.
func (h *remoteHub) send(ctx context.Context, user, id string, c remoteCommand, d time.Duration) (there, taken bool) {
	h.mu.Lock()
	t := h.find(user, id)
	if t == nil {
		h.mu.Unlock()
		return false, false
	}
	now := h.now()
	c.N, c.at = max(t.last+1, t.taken+1, now.UnixMilli()), now
	t.last = c.N
	h.expire(t)
	if c.Type == "play" || c.Type == "stop" { // whatever was waiting does not matter anymore
		t.queue = nil
	}
	if len(t.queue) >= remoteMaxCmds {
		t.queue = slices.Delete(t.queue, 0, 1)
	}
	t.queue = append(t.queue, c)
	h.follow(t)
	t.touch()
	h.mu.Unlock()

	taken = h.wait(ctx, t, d, func() bool { return t.taken >= c.N })
	if !taken {
		h.mu.Lock()
		t.queue = slices.DeleteFunc(t.queue, func(q remoteCommand) bool { return q.N == c.N })
		h.mu.Unlock()
	}
	return true, taken
}
