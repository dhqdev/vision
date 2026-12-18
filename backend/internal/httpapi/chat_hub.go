package httpapi

import (
	"encoding/json"
	"sync"
)

// chatHub delivers chat events in real time to the open event streams
// (GET /api/chat/events). Users get the events of their own conversation;
// administrators (the support team) also get the events of every
// conversation, prefixed "admin-".
type chatHub struct {
	mu     sync.Mutex
	byUser map[string]map[*chatSub]struct{}
	admins map[*chatSub]struct{}
}

type chatSub struct {
	userID string
	admin  bool
	ch     chan []byte
	closed bool
}

func newChatHub() *chatHub {
	return &chatHub{byUser: map[string]map[*chatSub]struct{}{}, admins: map[*chatSub]struct{}{}}
}

// subscribe registers a stream. The returned channel is closed when the
// stream falls too far behind (the client reconnects and reloads).
func (h *chatHub) subscribe(userID string, admin bool) *chatSub {
	sub := &chatSub{userID: userID, admin: admin, ch: make(chan []byte, 64)}
	h.mu.Lock()
	firstOfUser := len(h.byUser[userID]) == 0
	supportWasOnline := len(h.admins) > 0
	if h.byUser[userID] == nil {
		h.byUser[userID] = map[*chatSub]struct{}{}
	}
	h.byUser[userID][sub] = struct{}{}
	if admin {
		h.admins[sub] = struct{}{}
	}
	h.mu.Unlock()
	if admin && !supportWasOnline {
		h.broadcastPresence(true)
	}
	if firstOfUser {
		h.toAdmins(userID, map[string]any{"type": "admin-presence", "userId": userID, "online": true})
	}
	return sub
}

func (h *chatHub) unsubscribe(sub *chatSub) {
	h.mu.Lock()
	if set := h.byUser[sub.userID]; set != nil {
		delete(set, sub)
		if len(set) == 0 {
			delete(h.byUser, sub.userID)
		}
	}
	_, wasAdmin := h.admins[sub]
	delete(h.admins, sub)
	supportOffline := wasAdmin && len(h.admins) == 0
	userOffline := len(h.byUser[sub.userID]) == 0
	if !sub.closed {
		sub.closed = true
		close(sub.ch)
	}
	h.mu.Unlock()
	if supportOffline {
		h.broadcastPresence(false)
	}
	if userOffline {
		h.toAdmins(sub.userID, map[string]any{"type": "admin-presence", "userId": sub.userID, "online": false})
	}
}

// send queues an event without blocking; a stream that cannot keep up is
// closed. Callers hold h.mu.
func (h *chatHub) send(sub *chatSub, msg []byte) {
	if sub.closed {
		return
	}
	select {
	case sub.ch <- msg:
	default:
		sub.closed = true
		close(sub.ch)
	}
}

func encodeEvent(ev any) []byte {
	b, _ := json.Marshal(ev)
	return b
}

// toUser sends an event to every stream of a user.
func (h *chatHub) toUser(userID string, ev any) {
	msg := encodeEvent(ev)
	h.mu.Lock()
	defer h.mu.Unlock()
	for sub := range h.byUser[userID] {
		h.send(sub, msg)
	}
}

// toAdmins sends an event to every administrator stream, except those of the
// user the event is about (an admin is never the support of their own chat).
func (h *chatHub) toAdmins(aboutUser string, ev any) {
	msg := encodeEvent(ev)
	h.mu.Lock()
	defer h.mu.Unlock()
	for sub := range h.admins {
		if sub.userID != aboutUser {
			h.send(sub, msg)
		}
	}
}

func (h *chatHub) broadcastPresence(online bool) {
	msg := encodeEvent(map[string]any{"type": "presence", "supportOnline": online})
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, set := range h.byUser {
		for sub := range set {
			if !sub.admin {
				h.send(sub, msg)
			}
		}
	}
}

// supportOnline reports whether an administrator has the app open.
func (h *chatHub) supportOnline() bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.admins) > 0
}

// online reports whether a user has the app open.
func (h *chatHub) online(userID string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.byUser[userID]) > 0
}
