package httpapi

import (
	"encoding/json"
	"io"
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

const (
	remoteMaxPlay  = 128 << 10 // what the player opens, as JSON
	remoteMaxState = 8 << 10
)

var remoteIDRe = regexp.MustCompile(`^[A-Za-z0-9_-]{8,64}$`)

// remoteName is the TV's name as the person reads it: the one chosen on the
// TV ("Sala") or the one its browser tells.
func remoteName(chosen, ua string) string {
	name := strings.Join(strings.Fields(chosen), " ")
	if name == "" || utf8.RuneCountInString(name) > 24 {
		name = strings.TrimPrefix(deviceName(ua), "Vision na ")
		if !strings.Contains(name, "TV") {
			return "TV"
		}
	}
	return name
}

// readRemote decodes the body and reads the rest of it: only then does the
// server notice a TV that closed the connection while it waits.
func readRemote(w http.ResponseWriter, r *http.Request, v any) bool {
	if err := readJSON(r, v); err != nil {
		badRequest(w, r, err.Error())
		return false
	}
	_, _ = io.Copy(io.Discard, r.Body)
	return true
}

func remoteState(w http.ResponseWriter, r *http.Request, state json.RawMessage) bool {
	if len(state) > remoteMaxState || (len(state) > 0 && state[0] != '{' && string(state) != "null") {
		badRequest(w, r, "invalid state")
		return false
	}
	return true
}

// handleRemoteTVPoll is the TV's side: it says the TV is there and waits for commands.
func (s *Server) handleRemoteTVPoll(w http.ResponseWriter, r *http.Request) {
	var in remotePoll
	if !readRemote(w, r, &in) || !remoteState(w, r, in.State) {
		return
	}
	if !remoteIDRe.MatchString(in.ID) {
		badRequest(w, r, "invalid id")
		return
	}
	in.Name = remoteName(in.Name, r.UserAgent())
	cmds, followed, ok := s.remote.poll(r.Context(), principal(r).UserID, in, remoteWait)
	if !ok {
		writeError(w, r, http.StatusTooManyRequests, "too_many_tvs", "too many TVs open in this account")
		return
	}
	if cmds == nil {
		cmds = []remoteCommand{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"commands": cmds, "followed": followed})
}

// handleRemoteTVState keeps what the TV plays between two polls.
func (s *Server) handleRemoteTVState(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ID    string          `json:"id"`
		State json.RawMessage `json:"state"`
		Left  bool            `json:"left"` // the app was closed or went to the background
	}
	if !readRemote(w, r, &in) || !remoteState(w, r, in.State) {
		return
	}
	user := principal(r).UserID
	if in.Left {
		s.remote.leave(user, in.ID)
		w.WriteHeader(http.StatusNoContent)
		return
	}
	followed, _ := s.remote.report(user, in.ID, in.State)
	writeJSON(w, http.StatusOK, map[string]bool{"followed": followed})
}

// handleRemoteTVs lists the TVs of the account with Vision open.
func (s *Server) handleRemoteTVs(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"tvs": s.remote.list(principal(r).UserID)})
}

func (s *Server) remoteGone(w http.ResponseWriter, r *http.Request) {
	writeError(w, r, http.StatusNotFound, "tv_gone", "Esta TV não está com o Vision aberto agora.")
}

// handleRemoteTV follows one TV: ?rev= waits until something changes.
func (s *Server) handleRemoteTV(w http.ResponseWriter, r *http.Request) {
	rev, err := strconv.ParseInt(r.URL.Query().Get("rev"), 10, 64)
	if err != nil {
		rev = -1
	}
	v, ok := s.remote.watch(r.Context(), principal(r).UserID, r.PathValue("id"), rev, remoteWait)
	if !ok {
		s.remoteGone(w, r)
		return
	}
	writeJSON(w, http.StatusOK, v)
}

// handleRemoteCommand sends a command of the phone to a TV.
func (s *Server) handleRemoteCommand(w http.ResponseWriter, r *http.Request) {
	var c remoteCommand
	if !readRemote(w, r, &c) {
		return
	}
	finite := func(v float64) bool { return !math.IsNaN(v) && math.Abs(v) < 1e7 }
	ok := finite(c.Position) && c.Position >= 0 && finite(c.Seconds)
	switch c.Type {
	case "play":
		ok = ok && len(c.Play) > 0 && len(c.Play) <= remoteMaxPlay && c.Play[0] == '{'
	case "pause", "resume", "seek", "skip", "next", "stop":
		c.Play = nil
	default:
		ok = false
	}
	if !ok {
		badRequest(w, r, "invalid command")
		return
	}
	// Who sends it is what the session says, never the body.
	p := principal(r)
	c.Profile, c.From = p.Owner(), deviceName(r.UserAgent())
	there, taken := s.remote.send(r.Context(), p.UserID, r.PathValue("id"), c, remoteTake)
	if !there {
		s.remoteGone(w, r)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"taken": taken})
}
