// Package updater confere se saiu versão nova do Vision nos pacotes do GitHub
// (as imagens em ghcr.io) e pede a troca.
//
// Conferir: lê as tags da imagem publicada (ghcr.io/dhqdev/vision-api, sem
// senha) e pega a maior versão X.Y.Z. Se for maior que a que está rodando, há
// atualização.
//
// Aplicar, o primeiro que existir:
//   - VISION_UPDATE_WEBHOOK (webhook do Portainer, Watchtower...): o painel chama;
//   - o serviço vision-updater da stack: o painel deixa o arquivo "request" na
//     pasta compartilhada (/data/updater) e ele roda `docker service update`
//     no web e na API. Ele marca "alive" a cada poucos segundos: é assim que se
//     sabe que está rodando.
//
// Sozinho (ligado por padrão): a cada poucos minutos confere e, com versão nova
// publicada, pede a troca do mesmo jeito. Cada push na main chega ao ar sem clique.
//
// O que muda em cada versão vem das releases do GitHub (uma por tag), e depois
// de cada troca o vision-updater limpa o Docker: contêineres parados, imagens
// sem uso, volumes anônimos sem uso e o cache de build (volumes com nome, como o
// vision_data, nunca).
package updater

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// StateStore keeps small values (the "update by itself" switch).
type StateStore interface {
	GetState(ctx context.Context, key string) (string, error)
	SetState(ctx context.Context, key, value string) error
}

// Options of the updater.
type Options struct {
	Image       string // ghcr.io/dhqdev/vision-api
	Dir         string // folder shared with the vision-updater service
	Webhook     string
	Current     string // version running now
	AutoDefault bool
	Repo        string // GitHub repository with the release notes (optional)
	Client      *http.Client
	State       StateStore
	Log         *slog.Logger

	registry string // base URL of the registry (tests)
	github   string // base URL of the GitHub API (tests)
}

// Updater checks and applies updates.
type Updater struct {
	o Options

	mu        sync.Mutex
	checkedAt time.Time
	latest    *Published
	err       string
	asked     struct {
		version string
		at      time.Time
	}
	// GitHub releases, read again only when a new version shows up or after
	// notesFor (the API allows 60 calls an hour without a token).
	rel struct {
		list   []Release
		latest string
		at     time.Time
	}
}

// Published is the newest image in the registry.
type Published struct {
	Version     string    `json:"version"`
	Tag         string    `json:"tag"`
	Image       string    `json:"image"`
	Name        string    `json:"name,omitempty"`
	Body        string    `json:"body,omitempty"`
	URL         string    `json:"url,omitempty"`
	PublishedAt time.Time `json:"publishedAt,omitzero"`
}

// Release is one published version and what changed in it.
type Release struct {
	Version     string    `json:"version"`
	Name        string    `json:"name,omitempty"`
	URL         string    `json:"url,omitempty"`
	PublishedAt time.Time `json:"publishedAt,omitzero"`
	Sections    []Section `json:"sections"`
}

// Section is a block of the release notes ("Novidades", "Correções"...).
type Section struct {
	Title string   `json:"title"`
	Items []Change `json:"items"`
}

// Change is one line of the notes, with the commit when there is one.
type Change struct {
	Text   string `json:"text"`
	Commit string `json:"commit,omitempty"`
}

// Last is what the updater service did last.
type Last struct {
	Phase   string    `json:"phase"` // atualizando, ok, erro
	At      time.Time `json:"at"`
	Message string    `json:"message"`
}

// Service is the state of the vision-updater service.
type Service struct {
	Alive   bool  `json:"alive"`
	Pending bool  `json:"pending"`
	Last    *Last `json:"last"`
	// Version of its script (the "versao" file; 1 when missing). Outdated: it
	// is running but older than ServiceYAML, so it does not clean the Docker.
	Version  int  `json:"version"`
	Outdated bool `json:"outdated"`
}

// Status is what the panel shows.
type Status struct {
	Latest    *Published `json:"latest"`
	Available bool       `json:"available"`
	Dev       bool       `json:"dev"` // running a development build (nothing to compare)
	Error     string     `json:"error"`
	CheckedAt time.Time  `json:"checkedAt,omitzero"`
	Image     string     `json:"image"`
	Mode      string     `json:"mode"` // atualizador, webhook or ""
	CanUpdate bool       `json:"canUpdate"`
	Auto      bool       `json:"auto"`
	Updater   Service    `json:"updater"`
	// Releases newer than the running version (newest first) and the release
	// of the running version itself.
	Releases  []Release `json:"releases"`
	Installed *Release  `json:"installed,omitempty"`
}

const (
	notesFor   = time.Hour
	cacheFor   = 2 * time.Minute
	aliveFor   = 90 * time.Second
	autoEvery  = 3 * time.Minute
	repeatWait = 30 * time.Minute
	autoKey    = "update_auto"
)

// ErrNoWay means neither the webhook nor the updater service is there.
var ErrNoWay = errors.New("nenhum jeito de atualizar configurado: adicione o serviço vision-updater na stack")

// New creates the updater.
func New(o Options) *Updater {
	if o.Client == nil {
		o.Client = &http.Client{Timeout: 15 * time.Second}
	}
	if o.Log == nil {
		o.Log = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	if o.github == "" {
		o.github = "https://api.github.com"
	}
	return &Updater{o: o}
}

// Image returns the image that is checked (without tag).
func (u *Updater) Image() string { return imageName(u.o.Image) }

// Auto reports whether updates are applied by themselves.
func (u *Updater) Auto(ctx context.Context) bool {
	if u.o.State != nil {
		if v, err := u.o.State.GetState(ctx, autoKey); err == nil && v != "" {
			return v == "1"
		}
	}
	return u.o.AutoDefault
}

// SetAuto turns the automatic update on or off.
func (u *Updater) SetAuto(ctx context.Context, on bool) error {
	if u.o.State == nil {
		return errors.New("sem onde guardar")
	}
	v := "0"
	if on {
		v = "1"
	}
	return u.o.State.SetState(ctx, autoKey, v)
}

// ServiceState reads what the vision-updater service left in the folder.
func (u *Updater) ServiceState() Service {
	var s Service
	if u.o.Dir == "" {
		return s
	}
	if raw, err := os.ReadFile(filepath.Join(u.o.Dir, "alive")); err == nil {
		if sec, err := strconv.ParseInt(strings.TrimSpace(string(raw)), 10, 64); err == nil {
			s.Alive = time.Since(time.Unix(sec, 0)) < aliveFor
		}
	}
	if _, err := os.Stat(filepath.Join(u.o.Dir, "request")); err == nil {
		s.Pending = true
	}
	s.Version = 1
	if raw, err := os.ReadFile(filepath.Join(u.o.Dir, "versao")); err == nil {
		if v, err := strconv.Atoi(strings.TrimSpace(string(raw))); err == nil && v > 0 {
			s.Version = v
		}
	}
	s.Outdated = s.Alive && s.Version < ServiceVersion
	if raw, err := os.ReadFile(filepath.Join(u.o.Dir, "state")); err == nil {
		f := strings.SplitN(strings.TrimSpace(string(raw)), " ", 3)
		if len(f) >= 2 {
			if sec, err := strconv.ParseInt(f[1], 10, 64); err == nil {
				l := &Last{Phase: f[0], At: time.Unix(sec, 0).UTC()}
				if len(f) == 3 {
					l.Message = f[2]
				}
				s.Last = l
			}
		}
	}
	return s
}

// Mode says how an update is applied ("" when it can't be).
func (u *Updater) Mode() string {
	switch {
	case u.o.Webhook != "":
		return "webhook"
	case u.ServiceState().Alive:
		return "atualizador"
	}
	return ""
}

// Status checks the registry (cached for 2 minutes unless force).
func (u *Updater) Status(ctx context.Context, force bool) Status {
	latest, err, at := u.check(ctx, force)
	cur, ok := parse(u.o.Current)
	st := Status{Latest: latest, Error: err, CheckedAt: at, Image: u.Image(), Mode: u.Mode(), Auto: u.Auto(ctx), Updater: u.ServiceState(), Dev: !ok}
	st.CanUpdate = st.Mode != ""
	if latest != nil && ok {
		if v, ok := parse(latest.Version); ok {
			st.Available = newer(v, cur)
		}
	}
	st.Releases = []Release{}
	if ok {
		for _, r := range u.releases() {
			v, _ := parse(r.Version)
			switch {
			case newer(v, cur):
				st.Releases = append(st.Releases, r)
			case !newer(cur, v) && st.Installed == nil:
				r := r
				st.Installed = &r
			}
		}
	}
	return st
}

func (u *Updater) releases() []Release {
	u.mu.Lock()
	defer u.mu.Unlock()
	return u.rel.list
}

func (u *Updater) check(ctx context.Context, force bool) (*Published, string, time.Time) {
	u.mu.Lock()
	defer u.mu.Unlock()
	if !force && !u.checkedAt.IsZero() && time.Since(u.checkedAt) < cacheFor {
		return u.latest, u.err, u.checkedAt
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	p, err := u.newest(ctx)
	u.checkedAt = time.Now().UTC()
	if err != nil {
		u.o.Log.Info("update check failed", "err", err)
		u.latest, u.err = nil, "não deu para consultar os pacotes do GitHub agora"
		return nil, u.err, u.checkedAt
	}
	u.latest, u.err = p, ""
	if u.rel.latest != p.Version || time.Since(u.rel.at) > notesFor {
		if list, err := u.fetchReleases(ctx); err == nil {
			u.rel.list, u.rel.latest, u.rel.at = list, p.Version, time.Now()
		} else {
			u.o.Log.Info("release notes unavailable", "err", err)
		}
	}
	for _, r := range u.rel.list {
		if r.Version == p.Version {
			p.Name, p.URL, p.PublishedAt, p.Body = r.Name, r.URL, r.PublishedAt, notesText(r)
			break
		}
	}
	return u.latest, "", u.checkedAt
}

// newest reads the tags of the image and keeps the biggest X.Y.Z.
func (u *Updater) newest(ctx context.Context) (*Published, error) {
	host, repo, err := splitImage(u.o.Image)
	if err != nil {
		return nil, err
	}
	base := "https://" + host
	if u.o.registry != "" {
		base = u.o.registry
	}
	var token string
	var best []int
	var bestTag string
	next := base + "/v2/" + repo + "/tags/list?n=1000"
	for page := 0; next != "" && page < 20; page++ {
		resp, err := u.registryGet(ctx, next, &token)
		if err != nil {
			return nil, err
		}
		var body struct {
			Tags []string `json:"tags"`
		}
		err = json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&body)
		link := resp.Header.Get("Link")
		resp.Body.Close()
		if err != nil {
			return nil, fmt.Errorf("lista de tags: %w", err)
		}
		for _, t := range body.Tags {
			if v, ok := parse(t); ok && (best == nil || newer(v, best)) {
				best, bestTag = v, t
			}
		}
		next = nextPage(base, link)
	}
	if best == nil {
		return nil, errors.New("nenhuma versão publicada")
	}
	v := fmt.Sprintf("%d.%d.%d", best[0], best[1], best[2])
	return &Published{Version: v, Tag: "v" + v, Image: imageName(u.o.Image) + ":" + bestTag}, nil
}

var reLink = regexp.MustCompile(`<([^>]+)>;\s*rel="next"`)

func nextPage(base, link string) string {
	m := reLink.FindStringSubmatch(link)
	if m == nil {
		return ""
	}
	if strings.HasPrefix(m[1], "/") {
		return base + m[1]
	}
	return m[1]
}

// registryGet does a GET, getting an anonymous token when the registry asks
// for one (WWW-Authenticate: Bearer realm=...,service=...,scope=...).
func (u *Updater) registryGet(ctx context.Context, target string, token *string) (*http.Response, error) {
	do := func() (*http.Response, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("Accept", "application/json")
		if *token != "" {
			req.Header.Set("Authorization", "Bearer "+*token)
		}
		return u.o.Client.Do(req)
	}
	resp, err := do()
	if err != nil {
		return nil, err
	}
	if resp.StatusCode == http.StatusUnauthorized && *token == "" {
		challenge := resp.Header.Get("WWW-Authenticate")
		resp.Body.Close()
		t, err := u.anonymousToken(ctx, challenge)
		if err != nil {
			return nil, err
		}
		*token = t
		if resp, err = do(); err != nil {
			return nil, err
		}
	}
	if resp.StatusCode != http.StatusOK {
		resp.Body.Close()
		return nil, fmt.Errorf("registro respondeu HTTP %d", resp.StatusCode)
	}
	return resp, nil
}

var reParam = regexp.MustCompile(`(\w+)="([^"]*)"`)

func (u *Updater) anonymousToken(ctx context.Context, challenge string) (string, error) {
	if !strings.HasPrefix(strings.ToLower(challenge), "bearer ") {
		return "", errors.New("o registro pediu senha (a imagem é privada?)")
	}
	p := map[string]string{}
	for _, m := range reParam.FindAllStringSubmatch(challenge, -1) {
		p[strings.ToLower(m[1])] = m[2]
	}
	realm, err := url.Parse(p["realm"])
	if err != nil || realm.Host == "" || (realm.Scheme != "https" && u.o.registry == "") {
		return "", errors.New("pedido de token inválido do registro")
	}
	q := realm.Query()
	for _, k := range []string{"service", "scope"} {
		if p[k] != "" {
			q.Set(k, p[k])
		}
	}
	realm.RawQuery = q.Encode()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, realm.String(), nil)
	if err != nil {
		return "", err
	}
	resp, err := u.o.Client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("token do registro: HTTP %d", resp.StatusCode)
	}
	var t struct {
		Token       string `json:"token"`
		AccessToken string `json:"access_token"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&t); err != nil {
		return "", err
	}
	if t.Token == "" {
		t.Token = t.AccessToken
	}
	if t.Token == "" {
		return "", errors.New("o registro não deu token")
	}
	return t.Token, nil
}

// fetchReleases reads the latest GitHub releases (newest first), skipping
// drafts, pre-releases and tags that are not X.Y.Z.
func (u *Updater) fetchReleases(ctx context.Context) ([]Release, error) {
	if u.o.Repo == "" {
		return nil, errors.New("sem repositório")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.o.github+"/repos/"+u.o.Repo+"/releases?per_page=50", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	resp, err := u.o.Client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("GitHub respondeu HTTP %d", resp.StatusCode)
	}
	var raw []struct {
		Tag         string    `json:"tag_name"`
		Name        string    `json:"name"`
		Body        string    `json:"body"`
		HTMLURL     string    `json:"html_url"`
		PublishedAt time.Time `json:"published_at"`
		Draft       bool      `json:"draft"`
		Pre         bool      `json:"prerelease"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(&raw); err != nil {
		return nil, err
	}
	out := make([]Release, 0, len(raw))
	for _, r := range raw {
		v, ok := parse(r.Tag)
		if !ok || r.Draft || r.Pre {
			continue
		}
		out = append(out, Release{
			Version: fmt.Sprintf("%d.%d.%d", v[0], v[1], v[2]), Name: r.Name, URL: r.HTMLURL, PublishedAt: r.PublishedAt,
			Sections: sections(r.Body),
		})
	}
	sort.SliceStable(out, func(i, j int) bool {
		a, _ := parse(out[i].Version)
		b, _ := parse(out[j].Version)
		return newer(a, b)
	})
	return out, nil
}

var reCommit = regexp.MustCompile(`\s*\(([0-9a-f]{7,40})\)$`)

// sections splits the notes of a release ("### Novidades" and "- item (sha)"
// lines). The Docker images list and the "Full Changelog" link are left out:
// the panel shows those itself.
func sections(body string) []Section {
	out := []Section{}
	cur := -1
	skip := false
	for _, line := range strings.Split(strings.ReplaceAll(body, "\r\n", "\n"), "\n") {
		l := strings.TrimSpace(line)
		switch {
		case strings.HasPrefix(l, "#"):
			title := strings.TrimSpace(strings.TrimLeft(l, "#"))
			skip = strings.HasPrefix(strings.ToLower(title), "docker")
			if !skip {
				out = append(out, Section{Title: title})
				cur = len(out) - 1
			}
		case strings.HasPrefix(l, "- ") || strings.HasPrefix(l, "* "):
			if skip {
				continue
			}
			c := Change{Text: strings.TrimSpace(l[2:])}
			if m := reCommit.FindStringSubmatch(c.Text); m != nil {
				c.Commit, c.Text = m[1], strings.TrimSpace(c.Text[:len(c.Text)-len(m[0])])
			}
			if c.Text == "" {
				continue
			}
			if cur < 0 {
				out = append(out, Section{Title: "Mudanças"})
				cur = len(out) - 1
			}
			if len(out[cur].Items) < 200 {
				out[cur].Items = append(out[cur].Items, c)
			}
		}
	}
	kept := out[:0]
	for _, s := range out {
		if len(s.Items) > 0 {
			kept = append(kept, s)
		}
	}
	return kept
}

// notesText writes the sections back as plain text (the "body" of latest).
func notesText(r Release) string {
	var b strings.Builder
	for _, s := range r.Sections {
		fmt.Fprintf(&b, "%s\n", s.Title)
		for _, c := range s.Items {
			fmt.Fprintf(&b, "- %s\n", c.Text)
		}
		b.WriteString("\n")
	}
	return strings.TrimSpace(b.String())
}

// Apply asks for the new images (this server goes down with the update).
func (u *Updater) Apply(ctx context.Context) error {
	switch u.Mode() {
	case "webhook":
		ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
		defer cancel()
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, u.o.Webhook, nil)
		if err != nil {
			return errors.New("VISION_UPDATE_WEBHOOK inválido")
		}
		resp, err := u.o.Client.Do(req)
		if err != nil {
			return errors.New("o webhook não respondeu")
		}
		resp.Body.Close()
		if resp.StatusCode >= 300 {
			return fmt.Errorf("o webhook respondeu HTTP %d", resp.StatusCode)
		}
	case "atualizador":
		tmp := filepath.Join(u.o.Dir, "request.tmp")
		if err := os.WriteFile(tmp, []byte(strconv.FormatInt(time.Now().Unix(), 10)), 0o666); err != nil {
			return fmt.Errorf("não deu para deixar o pedido para o vision-updater: %w", err)
		}
		if err := os.Rename(tmp, filepath.Join(u.o.Dir, "request")); err != nil {
			return err
		}
	default:
		return ErrNoWay
	}
	u.mu.Lock()
	u.checkedAt = time.Time{}
	u.mu.Unlock()
	return nil
}

// Tick is one round of the automatic update; true when it asked for one.
func (u *Updater) Tick(ctx context.Context) bool {
	if !u.Auto(ctx) || u.Mode() == "" || u.ServiceState().Pending {
		return false
	}
	st := u.Status(ctx, true)
	if !st.Available || st.Latest == nil {
		return false
	}
	u.mu.Lock()
	if u.asked.version == st.Latest.Version && time.Since(u.asked.at) < repeatWait {
		u.mu.Unlock()
		return false
	}
	u.asked.version, u.asked.at = st.Latest.Version, time.Now()
	u.mu.Unlock()
	u.o.Log.Info("new version published: updating by itself", "from", u.o.Current, "to", st.Latest.Version)
	if err := u.Apply(ctx); err != nil {
		u.o.Log.Warn("automatic update failed", "err", err)
		return false
	}
	return true
}

// Run checks every few minutes until ctx ends.
func (u *Updater) Run(ctx context.Context) {
	t := time.NewTimer(90 * time.Second) // lets the server settle first
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		u.Tick(ctx)
		t.Reset(autoEvery)
	}
}

// imageName drops the tag and the digest: "ghcr.io/x/y:latest" -> "ghcr.io/x/y".
func imageName(ref string) string {
	ref = strings.TrimSpace(ref)
	if i := strings.Index(ref, "@"); i >= 0 {
		ref = ref[:i]
	}
	if i := strings.LastIndex(ref, ":"); i > strings.LastIndex(ref, "/") {
		ref = ref[:i]
	}
	return ref
}

// splitImage turns "ghcr.io/dhqdev/vision-api[:tag]" into host and repository.
func splitImage(ref string) (string, string, error) {
	ref = imageName(ref)
	host, repo, ok := strings.Cut(ref, "/")
	if !ok || !strings.ContainsAny(host, ".:") {
		host, repo = "registry-1.docker.io", ref
		if !strings.Contains(repo, "/") {
			repo = "library/" + repo
		}
	}
	if repo == "" {
		return "", "", errors.New("imagem inválida")
	}
	return host, repo, nil
}

var reSemver = regexp.MustCompile(`^v?(\d+)\.(\d+)\.(\d+)$`)

// parse reads a release version "1.2.3" (or "v1.2.3"); dev builds don't parse.
func parse(v string) ([]int, bool) {
	m := reSemver.FindStringSubmatch(strings.TrimSpace(v))
	if m == nil {
		return nil, false
	}
	out := make([]int, 3)
	for i := range out {
		out[i], _ = strconv.Atoi(m[i+1])
	}
	return out, true
}

func newer(a, b []int) bool {
	for i := range a {
		if a[i] != b[i] {
			return a[i] > b[i]
		}
	}
	return false
}
