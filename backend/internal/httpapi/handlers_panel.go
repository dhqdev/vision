package httpapi

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/dhqdev/vision/backend/internal/auth"
	"github.com/dhqdev/vision/backend/internal/store"
	"github.com/dhqdev/vision/backend/internal/telegram"
	"github.com/dhqdev/vision/backend/internal/version"
)

// Painel do super admin (/admin): números, saúde do servidor, contas,
// acessos, erros e atualização. Tudo sob /api/superadmin/*.

// Player and app reports ------------------------------------------------------

type heartbeatInput struct {
	SessionID string          `json:"sessionId"`
	Type      string          `json:"type"`
	ID        string          `json:"id"`
	VideoID   string          `json:"videoId"`
	Name      string          `json:"name"`
	Poster    string          `json:"poster"`
	Source    string          `json:"source"` // torrent, http, hls, telegram...
	Position  float64         `json:"position"`
	Duration  float64         `json:"duration"`
	Playing   bool            `json:"playing"`
	Ended     bool            `json:"ended"`
	Stream    json.RawMessage `json:"stream,omitempty"` // for the automatic Telegram archive
}

func cut(v string, n int) string {
	if len(v) > n {
		return v[:n]
	}
	return v
}

// handleHeartbeat: the player reports every ~30 s while something plays.
func (s *Server) handleHeartbeat(w http.ResponseWriter, r *http.Request) {
	var in heartbeatInput
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	if len(in.SessionID) < 8 || len(in.SessionID) > 64 || in.ID == "" {
		badRequest(w, r, "sessionId and id are required")
		return
	}
	p := principal(r)
	ctx := r.Context()
	if in.Ended {
		_ = s.Store.EndPlayback(ctx, in.SessionID, p.UserID)
		w.WriteHeader(http.StatusNoContent)
		return
	}
	vid := in.VideoID
	if vid == "" {
		vid = in.ID
	}
	seconds, err := s.Store.Heartbeat(ctx, &store.PlaybackBeat{
		ID: in.SessionID, UserID: p.UserID, ProfileID: p.ProfileID, ItemType: cut(in.Type, 40), ItemID: cut(in.ID, 300),
		VideoID: cut(vid, 300), Name: cut(in.Name, 300), Poster: cut(in.Poster, 1000), Source: cut(in.Source, 40),
		Device: deviceName(r.UserAgent()), IP: s.clientIP(r), Position: int(in.Position), Duration: int(in.Duration), Playing: in.Playing,
	})
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if s.Telegram != nil && len(in.Stream) > 0 && len(in.Stream) < 64<<10 && in.Source != "telegram" {
		s.Telegram.AutoArchive(context.WithoutCancel(ctx), telegram.Request{
			ItemType: in.Type, ItemID: in.ID, VideoID: vid, Title: in.Name, Poster: in.Poster, Source: in.Stream, CreatedBy: "automático",
		}, seconds)
	}
	w.WriteHeader(http.StatusNoContent)
}

type errorReport struct {
	Kind     string `json:"kind"` // app or reproducao
	Message  string `json:"message"`
	Detail   string `json:"detail"`
	Path     string `json:"path"`
	Platform string `json:"platform"`
}

// handleErrorReport: the app reports a failure (works signed in or not).
func (s *Server) handleErrorReport(w http.ResponseWriter, r *http.Request) {
	var in errorReport
	if err := readJSON(r, &in); err != nil || strings.TrimSpace(in.Message) == "" {
		badRequest(w, r, "message is required")
		return
	}
	kind := store.ErrorApp
	if in.Kind == store.ErrorPlayback {
		kind = store.ErrorPlayback
	}
	uid := ""
	if tok, ok := bearer(r); ok {
		if c, err := s.Auth.ParseAccess(tok); err == nil {
			uid = c.Subject
		}
	}
	platform := in.Platform
	if platform == "" {
		platform = platformOf(r.UserAgent())
	}
	_ = s.Store.AddError(r.Context(), &store.AppError{Kind: kind, UserID: uid, Message: in.Message, Detail: in.Detail, Path: in.Path,
		Platform: platform, UserAgent: r.UserAgent(), IP: s.clientIP(r)})
	w.WriteHeader(http.StatusNoContent)
}

// recordServerError keeps unexpected 500s for the panel.
func (s *Server) recordServerError(r *http.Request, err error) {
	uid := ""
	if p := principal(r); p != nil {
		uid = p.UserID
	}
	_ = s.Store.AddError(context.WithoutCancel(r.Context()), &store.AppError{Kind: store.ErrorServer, UserID: uid, Message: err.Error(),
		Detail: r.Method + " " + r.URL.Path + " · " + reqID(r), Path: r.URL.Path, Platform: platformOf(r.UserAgent()), UserAgent: r.UserAgent(), IP: s.clientIP(r)})
}

// Overview -----------------------------------------------------------------

func dayKey(t time.Time) string { return t.UTC().Format("2006-01-02") }

func (s *Server) handlePanelOverview(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	now := time.Now()
	users, err := s.Store.ListUsers(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var total, admins, disabled, new7, active30, active1 int
	for _, u := range users {
		total++
		if u.Role == store.RoleAdmin {
			admins++
		}
		if u.Disabled {
			disabled++
		}
		if now.Sub(u.CreatedAt) <= 7*24*time.Hour {
			new7++
		}
		if u.LastLoginAt != nil && now.Sub(*u.LastLoginAt) <= 30*24*time.Hour {
			active30++
		}
	}
	watching, _ := s.Store.WatchingNow(ctx)
	sessions, _ := s.Store.CountActiveSessions(ctx, now.Add(-15*time.Minute))
	logins24, _ := s.Store.CountLogins(ctx, now.Add(-24*time.Hour), true)
	failed24, _ := s.Store.CountLogins(ctx, now.Add(-24*time.Hour), false)
	errs24, _ := s.Store.CountErrors(ctx, now.Add(-24*time.Hour))
	watched, _ := s.Store.WatchedPerDay(ctx, "", now.AddDate(0, 0, -13))
	viewers, _ := s.Store.ViewersPerDay(ctx, now.AddDate(0, 0, -6))
	week, prevWeek := 0, 0
	for d, n := range watched {
		if d >= dayKey(now.AddDate(0, 0, -6)) {
			week += n
		} else {
			prevWeek += n
		}
	}
	distinct := map[string]bool{}
	for _, p := range watching {
		distinct[p.UserID] = true
	}
	if n, ok := viewers[dayKey(now)]; ok {
		active1 = n
	}
	top, _ := s.Store.TopTitles(ctx, now.AddDate(0, 0, -7), 8)
	unread, _ := s.Store.ChatUnreadForSupport(ctx)
	systemAddons, _ := s.Store.ListSystemAddons(ctx)
	addonsOK, addonsDown := 0, 0
	for _, a := range systemAddons {
		if !a.Enabled {
			continue
		}
		if a.CheckStatus >= 200 && a.CheckStatus < 400 {
			addonsOK++
		} else if a.CheckAt != nil {
			addonsDown++
		}
	}
	var tg map[string]any
	if s.Telegram != nil {
		counts, bytes, err := s.Store.TelegramCounts(ctx)
		if err == nil {
			tg = map[string]any{"configured": s.Telegram.Configured(), "enabled": s.Telegram.Active(), "done": counts[store.TelegramDone],
				"pending": counts[store.TelegramPending] + counts[store.TelegramSending], "failed": counts[store.TelegramFailed], "bytes": bytes}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"users":       map[string]int{"total": total, "admins": admins, "disabled": disabled, "new7d": new7, "active30d": active30, "watchedToday": active1},
		"watchingNow": map[string]any{"sessions": len(watching), "users": len(distinct), "list": watching},
		"sessions15m": sessions, "logins24h": logins24, "failedLogins24h": failed24,
		"errors24h": errs24, "watchedWeek": week, "watchedPrevWeek": prevWeek,
		"topTitles": top, "unreadMessages": unread,
		"addons":   map[string]int{"total": len(systemAddons), "ok": addonsOK, "down": addonsDown},
		"telegram": tg, "version": version.Get(), "uptimeSeconds": int(time.Since(s.StartedAt).Seconds()),
	})
}

// handlePanelCharts: series per day of the period (?days=7|30|90) and the
// totals of the period before, to compare.
func (s *Server) handlePanelCharts(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	days := queryInt(r, "days", 30, 7, 365)
	now := time.Now().UTC()
	from := now.AddDate(0, 0, -(2*days - 1))
	from = time.Date(from.Year(), from.Month(), from.Day(), 0, 0, 0, 0, time.UTC)
	signups, err := s.Store.SignupsPerDay(ctx, from)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	logins, _ := s.Store.LoginsPerDay(ctx, from, true)
	failed, _ := s.Store.LoginsPerDay(ctx, from, false)
	watched, _ := s.Store.WatchedPerDay(ctx, "", from)
	viewers, _ := s.Store.ViewersPerDay(ctx, from)
	errs, _ := s.Store.ErrorsPerDay(ctx, from)
	type day struct {
		Day     string `json:"day"`
		Signups int    `json:"signups"`
		Logins  int    `json:"logins"`
		Failed  int    `json:"failed"`
		Seconds int    `json:"seconds"`
		Viewers int    `json:"viewers"`
		Errors  int    `json:"errors"`
	}
	series := make([]day, 0, days)
	prev := day{}
	for i := 0; i < 2*days; i++ {
		k := dayKey(from.AddDate(0, 0, i))
		d := day{Day: k, Signups: signups[k], Logins: logins[k], Failed: failed[k], Seconds: watched[k], Viewers: viewers[k], Errors: errs[k]}
		if i < days {
			prev.Signups += d.Signups
			prev.Logins += d.Logins
			prev.Failed += d.Failed
			prev.Seconds += d.Seconds
			prev.Errors += d.Errors
			continue
		}
		series = append(series, d)
	}
	hours, _ := s.Store.WatchedPerHour(ctx, now.AddDate(0, 0, -days))
	// Devices: the platforms of the playback of the period.
	plays, _ := s.Store.ListPlayback(ctx, store.PlaybackFilter{Since: now.AddDate(0, 0, -days), Limit: 500})
	devices := map[string]int{}
	sources := map[string]int{}
	for _, p := range plays {
		name := p.Device
		if _, o, ok := strings.Cut(name, " no "); ok {
			name = o
		}
		if name == "" {
			name = "Outro"
		}
		devices[name] += p.Seconds
		src := p.Source
		if src == "" {
			src = "outro"
		}
		sources[src] += p.Seconds
	}
	top, _ := s.Store.TopTitles(ctx, now.AddDate(0, 0, -days), 10)
	writeJSON(w, http.StatusOK, map[string]any{
		"days": days, "series": series, "previous": prev, "hours": hours,
		"devices": rank(devices), "sources": rank(sources), "topTitles": top,
	})
}

type ranked struct {
	Name  string `json:"name"`
	Value int    `json:"value"`
}

func rank(m map[string]int) []ranked {
	out := make([]ranked, 0, len(m))
	for k, v := range m {
		if v > 0 {
			out = append(out, ranked{k, v})
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Value != out[j].Value {
			return out[i].Value > out[j].Value
		}
		return out[i].Name < out[j].Name
	})
	return out
}

// Monitor --------------------------------------------------------------------

func (s *Server) handlePanelMonitor(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	lat, dbErr := s.Store.DBLatency(ctx)
	rows, _ := s.Store.CountRows(ctx)
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	out := map[string]any{
		"version": version.Get(), "uptimeSeconds": int(time.Since(s.StartedAt).Seconds()),
		"database": map[string]any{"ok": dbErr == nil, "latencyMs": float64(lat.Microseconds()) / 1000, "rows": rows, "sizeBytes": fileSize(s.Config.DBPath) + fileSize(s.Config.DBPath+"-wal")},
		"runtime": map[string]any{"go": runtime.Version(), "os": runtime.GOOS, "arch": runtime.GOARCH, "cpus": runtime.NumCPU(),
			"goroutines": runtime.NumGoroutine(), "heapBytes": mem.HeapAlloc, "sysBytes": mem.Sys, "gcRuns": mem.NumGC},
		"load":   loadAvg(),
		"memory": memInfo(),
		"disk":   diskUsage(s.Config.DataDir),
		"cache":  s.Client.CacheStats(),
	}
	tor := map[string]any{"enabled": s.Torrents != nil}
	if s.Torrents != nil {
		list := s.Torrents.List()
		var down float64
		var uploaded int64
		peers := 0
		for _, t := range list {
			down += t.DownloadSpeed
			uploaded += t.Uploaded
			peers += t.Peers
		}
		tor["active"], tor["downloadSpeed"], tor["uploaded"], tor["peers"], tor["list"] = len(list), down, uploaded, peers, list
		tor["cacheDisk"] = diskUsage(s.Config.TorrentDir)
	}
	out["torrents"] = tor
	tc := map[string]any{"enabled": s.Transcoder != nil}
	if s.Transcoder != nil {
		tc["version"], tc["hlsSessions"] = s.Transcoder.Version(), s.Transcoder.HLSActive()
	}
	out["transcoder"] = tc
	watching, _ := s.Store.WatchingNow(ctx)
	out["watching"] = watching
	sessions, _ := s.Store.CountActiveSessions(ctx, time.Now().Add(-15*time.Minute))
	out["sessions15m"] = sessions
	failed, _ := s.Store.CountLogins(ctx, time.Now().Add(-time.Hour), false)
	out["failedLogins1h"] = failed
	writeJSON(w, http.StatusOK, out)
}

func fileSize(p string) int64 {
	if st, err := os.Stat(p); err == nil {
		return st.Size()
	}
	return 0
}

func loadAvg() []float64 {
	b, err := os.ReadFile("/proc/loadavg")
	if err != nil {
		return nil
	}
	f := strings.Fields(string(b))
	out := []float64{}
	for i := 0; i < 3 && i < len(f); i++ {
		v, _ := strconv.ParseFloat(f[i], 64)
		out = append(out, v)
	}
	return out
}

func memInfo() map[string]int64 {
	f, err := os.Open("/proc/meminfo")
	if err != nil {
		return nil
	}
	defer f.Close()
	out := map[string]int64{}
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		k, v, ok := strings.Cut(sc.Text(), ":")
		if !ok {
			continue
		}
		switch k {
		case "MemTotal", "MemAvailable", "SwapTotal", "SwapFree":
			n, _ := strconv.ParseInt(strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(v), "kB")), 10, 64)
			out[map[string]string{"MemTotal": "total", "MemAvailable": "available", "SwapTotal": "swapTotal", "SwapFree": "swapFree"}[k]] = n * 1024
		}
	}
	return out
}

// Users ----------------------------------------------------------------------

type panelUser struct {
	store.User
	Sessions   int  `json:"sessions"`
	Seconds30d int  `json:"seconds30d"`
	Watching   bool `json:"watching"`
	Profiles   int  `json:"profiles"`
	TwoFA      bool `json:"twoFA,omitempty"`
}

func (s *Server) handlePanelUsers(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	users, err := s.Store.ListUsers(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	sessions, _ := s.Store.SessionsPerUser(ctx)
	usage, _ := s.Store.UsageAll(ctx)
	profiles, _ := s.Store.ProfilesPerUser(ctx)
	watching, _ := s.Store.WatchingNow(ctx)
	now := map[string]bool{}
	for _, p := range watching {
		now[p.UserID] = true
	}
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	filter := r.URL.Query().Get("filter")
	out := []panelUser{}
	for _, u := range users {
		if q != "" && !strings.Contains(strings.ToLower(u.Email+" "+u.Name), q) {
			continue
		}
		pu := panelUser{User: u, Sessions: sessions[u.ID], Seconds30d: usage[u.ID], Watching: now[u.ID], Profiles: profiles[u.ID]}
		switch filter {
		case "admins":
			if u.Role != store.RoleAdmin {
				continue
			}
		case "blocked":
			if !u.Disabled {
				continue
			}
		case "watching":
			if !pu.Watching {
				continue
			}
		case "inactive":
			if u.LastLoginAt != nil && time.Since(*u.LastLoginAt) < 30*24*time.Hour {
				continue
			}
		case "new":
			if time.Since(u.CreatedAt) > 7*24*time.Hour {
				continue
			}
		}
		out = append(out, pu)
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	writeJSON(w, http.StatusOK, map[string]any{"users": out, "total": len(users)})
}

func (s *Server) handlePanelUser(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := r.PathValue("id")
	u, err := s.Store.GetUserByID(ctx, id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	profiles, _ := s.Store.ListProfiles(ctx, id)
	if profiles == nil {
		profiles = []store.Profile{}
	}
	sessions, _ := s.Store.ListSessions(ctx, id, 50)
	logins, _ := s.Store.ListLogins(ctx, store.LoginFilter{UserID: id, Limit: 50})
	plays, _ := s.Store.ListPlayback(ctx, store.PlaybackFilter{UserID: id, Limit: 50})
	usage, _ := s.Store.UsageOf(ctx, id)
	perDay, _ := s.Store.WatchedPerDay(ctx, id, time.Now().AddDate(0, 0, -29))
	library, _ := s.Store.LibraryCountOf(ctx, id)
	chat, _ := s.Store.GetChatConversation(ctx, id)
	days := make([]map[string]any, 0, 30)
	for i := 29; i >= 0; i-- {
		k := dayKey(time.Now().AddDate(0, 0, -i))
		days = append(days, map[string]any{"day": k, "seconds": perDay[k]})
	}
	failed := 0
	for _, l := range logins {
		if !l.OK {
			failed++
		}
	}
	watchingNow := false
	for _, p := range plays {
		if time.Since(p.LastSeenAt) < 75*time.Second {
			watchingNow = true
		}
	}
	tf, _ := s.Store.GetTwoFactor(ctx, id)
	writeJSON(w, http.StatusOK, map[string]any{
		"user": u, "profiles": profiles, "sessions": sessions, "logins": logins, "playback": plays,
		"usage": usage, "perDay": days, "library": library, "failedLogins": failed, "watching": watchingNow,
		"chat": chat, "twoFA": tf != nil && tf.Active,
	})
}

func (s *Server) handlePanelCreateUser(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Email    string `json:"email"`
		Name     string `json:"name"`
		Password string `json:"password"`
		Role     string `json:"role"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	email, err := auth.NormalizeEmail(in.Email)
	if err != nil {
		badRequest(w, r, "e-mail inválido")
		return
	}
	hash, err := auth.HashPassword(in.Password)
	if err != nil {
		badRequest(w, r, "a senha precisa de pelo menos 8 caracteres")
		return
	}
	role := store.RoleUser
	if in.Role == store.RoleAdmin {
		role = store.RoleAdmin
	} else if in.Role != "" && in.Role != store.RoleUser {
		badRequest(w, r, "role must be admin or user")
		return
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name, _, _ = strings.Cut(email, "@")
	}
	if len([]rune(name)) > 80 {
		badRequest(w, r, "name is too long")
		return
	}
	u := &store.User{ID: auth.NewID(), Email: email, Name: name, PasswordHash: hash, Role: role}
	if err := s.Store.CreateUser(r.Context(), u); err != nil {
		if errors.Is(err, store.ErrConflict) {
			writeError(w, r, http.StatusConflict, "email_taken", "já existe uma conta com este e-mail")
			return
		}
		s.fail(w, r, err)
		return
	}
	dctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), s.Config.AddonTimeout+5*time.Second)
	s.Addons.InstallDefaults(dctx, u.ID)
	cancel()
	s.Log.Info("user created by super admin", "user", u.ID, "by", principal(r).UserID)
	writeJSON(w, http.StatusCreated, u)
}

func (s *Server) handlePanelPatchUser(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name     *string `json:"name"`
		Email    *string `json:"email"`
		Role     *string `json:"role"`
		Disabled *bool   `json:"disabled"`
		Password *string `json:"password"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	ctx := r.Context()
	id := r.PathValue("id")
	u, err := s.Store.GetUserByID(ctx, id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if u.SuperAdmin && (in.Email != nil || in.Role != nil || in.Disabled != nil || in.Password != nil) {
		writeError(w, r, http.StatusConflict, "managed_by_stack", "o e-mail, a senha e o papel do super admin são definidos na stack")
		return
	}
	losesAdmin := u.Role == store.RoleAdmin && !u.Disabled &&
		((in.Role != nil && *in.Role != store.RoleAdmin) || (in.Disabled != nil && *in.Disabled))
	if losesAdmin {
		if n, err := s.Store.CountAdmins(ctx); err == nil && n <= 1 {
			writeError(w, r, http.StatusConflict, "last_admin", "o servidor precisa de pelo menos um administrador ativo")
			return
		}
	}
	if in.Name != nil || in.Email != nil {
		name, email := u.Name, u.Email
		if in.Name != nil {
			name = strings.TrimSpace(*in.Name)
			if name == "" || len([]rune(name)) > 80 {
				badRequest(w, r, "o nome precisa ter de 1 a 80 caracteres")
				return
			}
		}
		if in.Email != nil {
			if email, err = auth.NormalizeEmail(*in.Email); err != nil {
				badRequest(w, r, "e-mail inválido")
				return
			}
		}
		if err := s.Store.UpdateUserProfile(ctx, id, name, email); err != nil {
			if errors.Is(err, store.ErrConflict) {
				writeError(w, r, http.StatusConflict, "email_taken", "já existe uma conta com este e-mail")
				return
			}
			s.fail(w, r, err)
			return
		}
	}
	if in.Role != nil {
		if *in.Role != store.RoleAdmin && *in.Role != store.RoleUser {
			badRequest(w, r, "role must be admin or user")
			return
		}
		if err := s.Store.SetUserRole(ctx, id, *in.Role); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	if in.Password != nil {
		hash, err := auth.HashPassword(*in.Password)
		if err != nil {
			badRequest(w, r, "a senha precisa de pelo menos 8 caracteres")
			return
		}
		if err := s.Store.UpdatePassword(ctx, id, hash); err != nil {
			s.fail(w, r, err)
			return
		}
		_ = s.Store.RevokeUserTokens(ctx, id)
	}
	if in.Disabled != nil {
		if err := s.Store.SetUserDisabled(ctx, id, *in.Disabled); err != nil {
			s.fail(w, r, err)
			return
		}
		if *in.Disabled {
			_ = s.Store.RevokeUserTokens(ctx, id)
		}
	}
	u, err = s.Store.GetUserByID(ctx, id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, u)
}

// handlePanelImpersonate opens a session as the user ("entrar como"). The
// session is marked, and the access is recorded in the user's log.
func (s *Server) handlePanelImpersonate(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	u, err := s.Store.GetUserByID(ctx, r.PathValue("id"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if u.SuperAdmin {
		writeError(w, r, http.StatusConflict, "self", "esta já é a conta do super admin")
		return
	}
	if u.Disabled {
		writeError(w, r, http.StatusConflict, "account_disabled", "reative a conta antes de entrar como ela")
		return
	}
	p := principal(r)
	_ = s.Store.RecordLogin(ctx, &store.LoginEvent{UserID: u.ID, Email: u.Email, OK: true, Reason: "entrou_como:" + p.Email, IP: s.clientIP(r), UserAgent: r.UserAgent()})
	pair, err := s.Auth.Issue(auth.WithClient(ctx, auth.Client{IP: s.clientIP(r), ByAdmin: p.UserID}), u, r.UserAgent())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.Log.Info("super admin entered as user", "user", u.ID, "by", p.UserID)
	writeJSON(w, http.StatusOK, pair)
}

func (s *Server) handlePanelRevokeUserSessions(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, err := s.Store.GetUserByID(r.Context(), id); err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.Store.RevokeUserTokens(r.Context(), id); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handlePanelRevokeSession(w http.ResponseWriter, r *http.Request) {
	if err := s.Store.RevokeSession(r.Context(), r.PathValue("id"), ""); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// Access, playback, errors ----------------------------------------------------------

func (s *Server) handlePanelLogins(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	f := store.LoginFilter{UserID: q.Get("user"), OnlyFailed: queryBool(r, "failed"), Query: strings.TrimSpace(q.Get("q")), Limit: queryInt(r, "limit", 200, 1, 1000)}
	if d := queryInt(r, "days", 0, 0, 365); d > 0 {
		f.Since = time.Now().AddDate(0, 0, -d)
	}
	list, err := s.Store.ListLogins(r.Context(), f)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	// The same IP failing many times is worth a look.
	byIP := map[string]int{}
	for _, l := range list {
		if !l.OK && l.IP != "" {
			byIP[l.IP]++
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"logins": list, "failuresByIP": rank(byIP)})
}

func (s *Server) handlePanelSessions(w http.ResponseWriter, r *http.Request) {
	list, err := s.Store.ListSessions(r.Context(), r.URL.Query().Get("user"), queryInt(r, "limit", 300, 1, 1000))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sessions": list})
}

func (s *Server) handlePanelPlayback(w http.ResponseWriter, r *http.Request) {
	f := store.PlaybackFilter{UserID: r.URL.Query().Get("user"), Limit: queryInt(r, "limit", 100, 1, 500)}
	if queryBool(r, "now") {
		f.Since = time.Now().Add(-75 * time.Second)
	}
	list, err := s.Store.ListPlayback(r.Context(), f)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"playback": list})
}

func (s *Server) handlePanelErrors(w http.ResponseWriter, r *http.Request) {
	list, err := s.Store.ListErrors(r.Context(), r.URL.Query().Get("kind"), queryInt(r, "limit", 200, 1, 1000))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	counts, _ := s.Store.CountErrors(r.Context(), time.Now().Add(-24*time.Hour))
	writeJSON(w, http.StatusOK, map[string]any{"errors": list, "last24h": counts})
}

func (s *Server) handlePanelClearErrors(w http.ResponseWriter, r *http.Request) {
	var id int64
	if v := r.PathValue("id"); v != "" {
		n, err := strconv.ParseInt(v, 10, 64)
		if err != nil || n <= 0 {
			badRequest(w, r, "invalid id")
			return
		}
		id = n
	}
	if err := s.Store.ClearErrors(r.Context(), id); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// Update ---------------------------------------------------------------------

type releaseInfo struct {
	Tag         string    `json:"tag"`
	Name        string    `json:"name"`
	Body        string    `json:"body"`
	URL         string    `json:"url"`
	PublishedAt time.Time `json:"publishedAt"`
}

var releaseCache struct {
	sync.Mutex
	at   time.Time
	info *releaseInfo
	err  string
}

func (s *Server) latestRelease(ctx context.Context, force bool) (*releaseInfo, string) {
	releaseCache.Lock()
	defer releaseCache.Unlock()
	if !force && time.Since(releaseCache.at) < 30*time.Minute {
		return releaseCache.info, releaseCache.err
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.github.com/repos/"+s.Config.UpdateRepo+"/releases/latest", nil)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "vision-panel")
	releaseCache.at = time.Now()
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		releaseCache.info, releaseCache.err = nil, "não deu para consultar o GitHub"
		return nil, releaseCache.err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		releaseCache.info, releaseCache.err = nil, fmt.Sprintf("GitHub respondeu HTTP %d", resp.StatusCode)
		return nil, releaseCache.err
	}
	var raw struct {
		TagName     string    `json:"tag_name"`
		Name        string    `json:"name"`
		Body        string    `json:"body"`
		HTMLURL     string    `json:"html_url"`
		PublishedAt time.Time `json:"published_at"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&raw); err != nil {
		releaseCache.info, releaseCache.err = nil, "resposta inesperada do GitHub"
		return nil, releaseCache.err
	}
	releaseCache.info = &releaseInfo{Tag: raw.TagName, Name: raw.Name, Body: cut(raw.Body, 20000), URL: raw.HTMLURL, PublishedAt: raw.PublishedAt}
	releaseCache.err = ""
	return releaseCache.info, ""
}

func normVersion(v string) string { return strings.TrimPrefix(strings.TrimSpace(v), "v") }

func (s *Server) handlePanelUpdate(w http.ResponseWriter, r *http.Request) {
	cur := version.Get()
	latest, errMsg := s.latestRelease(r.Context(), queryBool(r, "refresh"))
	out := map[string]any{"current": cur, "latest": latest, "error": errMsg, "canUpdate": s.Config.UpdateWebhook != "", "repo": s.Config.UpdateRepo}
	out["available"] = latest != nil && newerVersion(normVersion(latest.Tag), normVersion(cur.Version))
	writeJSON(w, http.StatusOK, out)
}

// newerVersion compares "1.2.3" style versions.
func newerVersion(a, b string) bool {
	pa, pb := strings.Split(a, "."), strings.Split(b, ".")
	for i := 0; i < max(len(pa), len(pb)); i++ {
		var x, y int
		if i < len(pa) {
			x, _ = strconv.Atoi(strings.SplitN(pa[i], "-", 2)[0])
		}
		if i < len(pb) {
			y, _ = strconv.Atoi(strings.SplitN(pb[i], "-", 2)[0])
		}
		if x != y {
			return x > y
		}
	}
	return false
}

// handlePanelRunUpdate calls the stack webhook (Portainer re-pulls the images).
func (s *Server) handlePanelRunUpdate(w http.ResponseWriter, r *http.Request) {
	if s.Config.UpdateWebhook == "" {
		writeError(w, r, http.StatusConflict, "no_webhook", "defina VISION_UPDATE_WEBHOOK na stack (webhook do Portainer) para atualizar pelo painel")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.Config.UpdateWebhook, nil)
	if err != nil {
		writeError(w, r, http.StatusBadRequest, "bad_webhook", "VISION_UPDATE_WEBHOOK inválido")
		return
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		writeError(w, r, http.StatusBadGateway, "webhook_failed", "o webhook da stack não respondeu")
		return
	}
	resp.Body.Close()
	if resp.StatusCode >= 300 {
		writeError(w, r, http.StatusBadGateway, "webhook_failed", fmt.Sprintf("o webhook da stack respondeu HTTP %d", resp.StatusCode))
		return
	}
	s.Log.Info("update requested from the panel", "by", principal(r).UserID)
	writeJSON(w, http.StatusAccepted, map[string]any{"ok": true})
}
