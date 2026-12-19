// Package telegram arquiva vídeos num canal do Telegram e toca de volta de lá.
//
// Envio: a fila pega um título por vez, o ffmpeg monta um MP4 com o índice no
// começo (toca no Telegram sem baixar tudo), e o arquivo sobe para o canal
// pelo MTProto, como bot. Reprodução: cada pedido do player (com Range) é
// atendido puxando só aquele trecho do Telegram. O menu do bot (/start,
// /catalogo) navega pelo que já está no canal e encaminha o vídeo.
//
// Arquive somente conteúdo próprio ou cujo contrato permita armazenamento e
// redistribuição.
package telegram

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/dhqdev/vision/backend/internal/store"
)

// ErrGone means the message is no longer in the channel.
var ErrGone = errors.New("o vídeo não está mais no canal do Telegram")

// ErrDisabled is returned while the archive is off or not configured.
var ErrDisabled = errors.New("arquivo do Telegram desligado")

// Video is an upload.
type Video struct {
	Name     string
	Caption  string
	Body     io.Reader
	Size     int64
	Width    int
	Height   int
	Duration float64
	Thumb    []byte
	Progress func(sent int64)
}

// Client talks to Telegram (MTProto in production, a fake in tests).
type Client interface {
	Check(ctx context.Context) error
	Upload(ctx context.Context, v Video) (int64, error)
	Size(ctx context.Context, msgID int64) (int64, error)
	Read(ctx context.Context, msgID, offset, length int64, w io.Writer) error
	Delete(ctx context.Context, msgID int64) error
	Close()
}

// Prepared is the MP4 ready to go (a temporary file).
type Prepared struct {
	Path     string
	Width    int
	Height   int
	Duration float64
	Thumb    []byte
}

// Preparer turns the stream saved with the row into a local MP4 inside dir.
type Preparer func(ctx context.Context, f *store.TelegramFile, dir string) (*Prepared, error)

// Settings are changed in the panel.
type Settings struct {
	Enabled   bool `json:"enabled"`
	LimitMbps int  `json:"limitMbps"` // upload speed cap (0: no cap)
	OnlyIdle  bool `json:"onlyIdle"`  // only starts an upload while nobody is watching
	Auto      bool `json:"auto"`      // archives what people watch, as soon as they press play
	Bot       bool `json:"bot"`       // the bot menu (/start, /catalogo)
}

const settingsKey = "telegram_settings"

func defaultSettings() Settings {
	return Settings{Enabled: true, Auto: true, Bot: true}
}

// Config of the service.
type Config struct {
	BotToken   string
	ChannelID  string // Bot API format (-100...)
	APIID      int
	APIHash    string
	MaxBytes   int64
	TempDir    string
	Configured bool
	Missing    []string
}

// Service runs the queue, the bot menu and the playback.
type Service struct {
	cm      sync.RWMutex // guards cfg, client and source (swapped by Reconfigure)
	cfg     Config
	store   *store.Store
	client  Client
	factory ClientFactory
	source  string     // where the credentials came from: "painel", "stack" or ""
	life    sync.Mutex // serializes Start, Close and Reconfigure
	prepare Preparer
	log     *slog.Logger
	http    *http.Client
	botAPI  string // base URL of the Bot API (tests point it elsewhere)

	mu          sync.Mutex
	settings    Settings
	progress    map[int64]*progress
	cancelCur   context.CancelFunc
	curID       int64
	lastWatch   time.Time
	botStatus   string
	botOffset   int64
	stop        context.CancelFunc
	done        chan struct{}
	wake        chan struct{}
	idleSlack   time.Duration
	pollEvery   time.Duration
	watchingNow func(ctx context.Context) bool
}

type progress struct {
	Phase string
	Sent  int64
	Total int64
}

// New creates the service (Start runs it).
func New(cfg Config, st *store.Store, client Client, prepare Preparer, log *slog.Logger) *Service {
	s := &Service{
		cfg: cfg, store: st, client: client, prepare: prepare, log: log,
		http:     &http.Client{Timeout: 60 * time.Second},
		botAPI:   "https://api.telegram.org",
		settings: defaultSettings(), progress: map[int64]*progress{},
		wake: make(chan struct{}, 1), idleSlack: 20 * time.Second, pollEvery: 5 * time.Second,
	}
	s.watchingNow = func(ctx context.Context) bool {
		list, err := st.WatchingNow(ctx)
		return err == nil && len(list) > 0
	}
	if raw, err := st.GetState(context.Background(), settingsKey); err == nil {
		_ = json.Unmarshal([]byte(raw), &s.settings)
	}
	return s
}

// Configured reports whether every credential is set.
func (s *Service) Configured() bool {
	if s == nil {
		return false
	}
	s.cm.RLock()
	defer s.cm.RUnlock()
	return s.cfg.Configured && s.client != nil
}

// Active reports whether archived videos play and new ones are sent.
func (s *Service) Active() bool {
	if !s.Configured() {
		return false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.settings.Enabled
}

// Settings returns the current settings.
func (s *Service) Settings() Settings {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.settings
}

// Update changes the settings (nil fields stay).
func (s *Service) Update(ctx context.Context, enabled *bool, limit *int, onlyIdle, auto, bot *bool) (Settings, error) {
	s.mu.Lock()
	n := s.settings
	if enabled != nil {
		n.Enabled = *enabled
	}
	if limit != nil {
		n.LimitMbps = min(max(*limit, 0), 1000)
	}
	if onlyIdle != nil {
		n.OnlyIdle = *onlyIdle
	}
	if auto != nil {
		n.Auto = *auto
	}
	if bot != nil {
		n.Bot = *bot
	}
	s.settings = n
	cancel := s.cancelCur
	s.mu.Unlock()
	raw, _ := json.Marshal(n)
	if err := s.store.SetState(ctx, settingsKey, string(raw)); err != nil {
		return n, err
	}
	// Turned off mid-upload: the upload stops and goes back to the queue.
	if !n.Enabled && cancel != nil {
		cancel()
	}
	s.poke()
	return n, nil
}

func (s *Service) poke() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

// Start runs the queue and the bot menu until Close.
func (s *Service) Start() {
	s.life.Lock()
	defer s.life.Unlock()
	s.startLocked()
}

func (s *Service) startLocked() {
	if !s.Configured() || s.stop != nil {
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	s.stop = cancel
	s.done = make(chan struct{})
	_ = s.store.ResetSendingTelegramFiles(ctx)
	_ = os.RemoveAll(s.conf().TempDir)
	go func() {
		defer close(s.done)
		var wg sync.WaitGroup
		wg.Add(2)
		go func() { defer wg.Done(); s.queue(ctx) }()
		go func() { defer wg.Done(); s.botLoop(ctx) }()
		wg.Wait()
	}()
}

// Close stops the workers and disconnects.
func (s *Service) Close() {
	s.life.Lock()
	defer s.life.Unlock()
	s.stopLocked()
	if c := s.cl(); c != nil {
		c.Close()
	}
}

// stopLocked stops the queue and the bot menu (s.life held).
func (s *Service) stopLocked() {
	if s.stop != nil {
		s.stop()
		<-s.done
		s.stop, s.done = nil, nil
	}
}

// Queue ---------------------------------------------------------------------

// Request is what is archived.
type Request struct {
	ItemType  string
	ItemID    string
	VideoID   string
	Title     string
	Category  string
	Season    int
	Episode   int
	Poster    string
	Source    json.RawMessage // the Stremio stream
	CreatedBy string
}

var reEpisode = regexp.MustCompile(`:(\d+):(\d+)$`)

// Enqueue adds a video to the queue (or returns the existing row).
func (s *Service) Enqueue(ctx context.Context, q Request) (*store.TelegramFile, bool, error) {
	if !s.Configured() {
		return nil, false, ErrDisabled
	}
	if q.ItemType == "" || q.ItemID == "" || len(q.Source) == 0 || !json.Valid(q.Source) {
		return nil, false, errors.New("faltam o título e a fonte do vídeo")
	}
	if q.VideoID == "" {
		q.VideoID = q.ItemID
	}
	if m := reEpisode.FindStringSubmatch(q.VideoID); m != nil && q.Season == 0 {
		q.Season, _ = strconv.Atoi(m[1])
		q.Episode, _ = strconv.Atoi(m[2])
	}
	if q.Category == "" {
		q.Category = CategoryOf(q.ItemType)
	}
	title := strings.TrimSpace(q.Title)
	if title == "" {
		title = q.ItemID
	}
	if q.Season > 0 && !strings.Contains(title, fmt.Sprintf("T%d", q.Season)) {
		title = fmt.Sprintf("%s · T%dE%d", title, q.Season, q.Episode)
	}
	f, queued, err := s.store.QueueTelegramFile(ctx, &store.TelegramFile{
		ContentID: q.ItemType + ":" + q.VideoID, ItemType: q.ItemType, ItemID: q.ItemID, VideoID: q.VideoID,
		Title: truncate(title, 300), Category: truncate(q.Category, 80), Season: q.Season, Episode: q.Episode,
		Poster: truncate(q.Poster, 1000), Source: string(q.Source), CreatedBy: q.CreatedBy,
	})
	if queued {
		s.poke()
	}
	return f, queued, err
}

// CategoryOf names the category of a Stremio type.
func CategoryOf(t string) string {
	switch t {
	case "movie":
		return "Filmes"
	case "series":
		return "Séries"
	case "anime":
		return "Anime"
	case "tv", "channel":
		return "TV"
	}
	return "Outros"
}

// Retry puts a failed (or archived) row back in the queue.
func (s *Service) Retry(ctx context.Context, id int64) error {
	f, err := s.store.GetTelegramFile(ctx, id)
	if err != nil {
		return err
	}
	if f.Status == store.TelegramSending {
		return errors.New("este vídeo está sendo enviado agora")
	}
	if err := s.store.SetTelegramFileStatus(ctx, id, store.TelegramPending, ""); err != nil {
		return err
	}
	s.poke()
	return nil
}

// Remove deletes a row (and its message in the channel).
func (s *Service) Remove(ctx context.Context, id int64) error {
	f, err := s.store.GetTelegramFile(ctx, id)
	if err != nil {
		return err
	}
	s.mu.Lock()
	if s.curID == id && s.cancelCur != nil {
		s.cancelCur()
	}
	s.mu.Unlock()
	if c := s.cl(); f.MessageID > 0 && s.Configured() && c != nil {
		if err := c.Delete(ctx, f.MessageID); err != nil {
			s.log.Warn("telegram: não deu para apagar a mensagem do canal", "id", id, "err", s.redact(err))
		}
	}
	return s.store.DeleteTelegramFile(ctx, id)
}

func (s *Service) busyWatching(ctx context.Context) bool {
	s.mu.Lock()
	onlyIdle := s.settings.OnlyIdle
	s.mu.Unlock()
	if !onlyIdle {
		return false
	}
	now := time.Now()
	if s.watchingNow(ctx) {
		s.mu.Lock()
		s.lastWatch = now
		s.mu.Unlock()
		return true
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	// Right after a film is closed the connections are still winding down.
	return !s.lastWatch.IsZero() && now.Sub(s.lastWatch) < s.idleSlack
}

func (s *Service) queue(ctx context.Context) {
	for {
		if s.Active() && !s.busyWatching(ctx) {
			f, err := s.store.ClaimNextTelegramFile(ctx)
			if err == nil {
				s.process(ctx, f)
				continue
			}
			if !errors.Is(err, store.ErrNotFound) && ctx.Err() == nil {
				s.log.Warn("telegram: fila", "err", err)
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-s.wake:
		case <-time.After(s.pollEvery):
		}
	}
}

// process sends one row; it never panics the queue.
func (s *Service) process(parent context.Context, f *store.TelegramFile) {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	s.mu.Lock()
	s.cancelCur, s.curID = cancel, f.ID
	s.progress[f.ID] = &progress{Phase: "preparando"}
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		s.cancelCur, s.curID = nil, 0
		delete(s.progress, f.ID)
		s.mu.Unlock()
	}()
	// Turned off in the panel: the upload stops and goes back to the queue.
	// Someone watching never stops an upload that has started ("only while
	// idle" only holds back the start of the next one).
	go func() {
		t := time.NewTicker(s.pollEvery)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				if !s.Active() {
					cancel()
					return
				}
			}
		}
	}()
	err := s.send(ctx, f)
	switch {
	case err == nil:
	case parent.Err() != nil || errors.Is(err, context.Canceled) && ctx.Err() != nil:
		// paused (turned off or shutting down): back to the queue
		_ = s.store.SetTelegramFileStatus(context.WithoutCancel(parent), f.ID, store.TelegramPending, "")
	default:
		msg := s.redact(err)
		s.log.Warn("telegram: envio falhou", "id", f.ID, "title", f.Title, "err", msg)
		_ = s.store.SetTelegramFileStatus(context.WithoutCancel(parent), f.ID, store.TelegramFailed, msg)
	}
}

func (s *Service) send(ctx context.Context, f *store.TelegramFile) error {
	dir := filepath.Join(s.conf().TempDir, strconv.FormatInt(f.ID, 10))
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	p, err := s.prepare(ctx, f, dir)
	if err != nil {
		return err
	}
	st, err := os.Stat(p.Path)
	if err != nil {
		return err
	}
	if st.Size() > s.conf().MaxBytes {
		return fmt.Errorf("o vídeo ficou com %d MB; o Telegram aceita até %d MB por bot", st.Size()>>20, s.conf().MaxBytes>>20)
	}
	if p.Width <= 0 || p.Height <= 0 {
		return errors.New("não deu para ler a largura e a altura do vídeo")
	}
	_ = s.store.SetTelegramFileSize(ctx, f.ID, st.Size())
	file, err := os.Open(p.Path)
	if err != nil {
		return err
	}
	defer file.Close()
	s.setProgress(f.ID, "enviando", 0, st.Size())
	body := &throttled{r: file, limit: func() int64 {
		s.mu.Lock()
		defer s.mu.Unlock()
		return int64(s.settings.LimitMbps) * 125_000
	}, start: time.Now()}
	msgID, err := s.cl().Upload(ctx, Video{
		Name: fileName(f.Title), Caption: f.Title, Body: body, Size: st.Size(),
		Width: p.Width, Height: p.Height, Duration: p.Duration, Thumb: p.Thumb,
		Progress: func(sent int64) { s.setProgress(f.ID, "enviando", sent, st.Size()) },
	})
	if err != nil {
		return err
	}
	old := f.MessageID
	if err := s.store.FinishTelegramFile(context.WithoutCancel(ctx), f.ID, msgID, st.Size(), p.Width, p.Height, int(p.Duration)); err != nil {
		return err
	}
	// Re-sent: the old video stays until the new one is there, then goes.
	if old > 0 && old != msgID {
		if err := s.cl().Delete(context.WithoutCancel(ctx), old); err != nil {
			s.log.Warn("telegram: não deu para apagar o vídeo antigo", "message", old, "err", s.redact(err))
		}
	}
	s.log.Info("telegram: vídeo arquivado", "id", f.ID, "title", f.Title, "bytes", st.Size())
	return nil
}

func (s *Service) setProgress(id int64, phase string, sent, total int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if p := s.progress[id]; p != nil {
		p.Phase, p.Sent, p.Total = phase, sent, total
	}
}

// throttled caps the read speed at limit() bytes per second (read on every
// call, so a change in the panel takes effect at once).
type throttled struct {
	r     io.Reader
	limit func() int64
	start time.Time
	read  int64
}

func (t *throttled) Read(p []byte) (int, error) {
	n, err := t.r.Read(p)
	t.read += int64(n)
	if l := t.limit(); l > 0 {
		want := time.Duration(float64(t.read) / float64(l) * float64(time.Second))
		if d := want - time.Since(t.start); d > 0 {
			time.Sleep(min(d, 5*time.Second))
		}
	} else {
		t.start, t.read = time.Now(), 0
	}
	return n, err
}

var reUnsafeName = regexp.MustCompile(`[^\p{L}\p{N} ._()\-]+`)

func fileName(title string) string {
	n := strings.Join(strings.Fields(reUnsafeName.ReplaceAllString(title, " ")), " ")
	if n == "" {
		n = "video"
	}
	return truncate(n, 120) + ".mp4"
}

// Auto-archive -----------------------------------------------------------------

// AutoAfter is how much of a title someone has to watch for it to be archived.
const AutoAfter = 20 * time.Second

// AutoArchive queues what people watch once they reach AutoAfter (when turned
// on). From then on it does not matter whether they keep watching: the upload
// goes on alone. A title already in the archive, in the queue or that failed
// is left alone: a failure goes back to the queue only by hand ("Tentar de novo").
func (s *Service) AutoArchive(ctx context.Context, q Request, watched time.Duration) {
	if !s.Active() || len(q.Source) == 0 || !s.Settings().Auto || watched < AutoAfter {
		return
	}
	if q.ItemType != "movie" && q.ItemType != "series" && q.ItemType != "anime" {
		return // live channels and radio are not archived
	}
	if q.VideoID == "" {
		q.VideoID = q.ItemID
	}
	if s.store.HasTelegramFile(ctx, q.ItemType+":"+q.VideoID) {
		return
	}
	if _, _, err := s.Enqueue(ctx, q); err != nil && !errors.Is(err, ErrDisabled) {
		s.log.Debug("telegram: arquivar automático", "err", err)
	}
}

// Archived returns the archived copy of a video, if playable now.
func (s *Service) Archived(ctx context.Context, itemType, videoID string) (*store.TelegramFile, bool) {
	if !s.Active() {
		return nil, false
	}
	f, err := s.store.ArchivedFor(ctx, itemType, videoID)
	return f, err == nil
}

// Playback ---------------------------------------------------------------------

var reRange = regexp.MustCompile(`^bytes=(\d*)-(\d*)$`)

// ServeFile plays an archived video, pulling from Telegram only the range the
// player asked for (nothing is written to disk).
func (s *Service) ServeFile(w http.ResponseWriter, r *http.Request, id int64) {
	if !s.Active() {
		http.Error(w, "arquivo do Telegram desligado", http.StatusServiceUnavailable)
		return
	}
	f, err := s.store.GetTelegramFile(r.Context(), id)
	if err != nil || f.Status != store.TelegramDone || f.MessageID <= 0 {
		http.Error(w, "vídeo não encontrado no arquivo do Telegram", http.StatusNotFound)
		return
	}
	size := f.SizeBytes
	if size <= 0 {
		size, err = s.cl().Size(r.Context(), f.MessageID)
		if err != nil {
			s.readFailed(w, r, f, err)
			return
		}
	}
	h := w.Header()
	h.Set("Accept-Ranges", "bytes")
	h.Set("Content-Type", "video/mp4")
	h.Set("Cache-Control", "private, max-age=3600")
	start, length := int64(0), size
	status := http.StatusOK
	if rg := strings.TrimSpace(r.Header.Get("Range")); rg != "" {
		a, b, ok := parseRange(rg, size)
		if !ok {
			h.Set("Content-Range", fmt.Sprintf("bytes */%d", size))
			w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
			return
		}
		start, length, status = a, b-a+1, http.StatusPartialContent
		h.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", a, b, size))
	}
	h.Set("Content-Length", strconv.FormatInt(length, 10))
	if r.Method == http.MethodHead {
		w.WriteHeader(status)
		return
	}
	fw := &firstWrite{w: w, status: status}
	if err := s.cl().Read(r.Context(), f.MessageID, start, length, fw); err != nil {
		if !fw.started {
			h.Del("Content-Length")
			h.Del("Content-Range")
			s.readFailed(w, r, f, err)
			return
		}
		if r.Context().Err() == nil {
			s.log.Warn("telegram: leitura parou no meio", "id", f.ID, "err", s.redact(err))
		}
	}
}

func (s *Service) readFailed(w http.ResponseWriter, r *http.Request, f *store.TelegramFile, err error) {
	if errors.Is(err, ErrGone) {
		// Deleted from the channel: sent again from the original source.
		_ = s.store.SetTelegramFileStatus(context.WithoutCancel(r.Context()), f.ID, store.TelegramPending, "O vídeo foi apagado do canal; enviando de novo.")
		s.poke()
		http.Error(w, ErrGone.Error(), http.StatusNotFound)
		return
	}
	if r.Context().Err() != nil {
		return
	}
	s.log.Warn("telegram: não deu para abrir o vídeo", "id", f.ID, "err", s.redact(err))
	http.Error(w, "não foi possível abrir o vídeo no Telegram", http.StatusBadGateway)
}

type firstWrite struct {
	w       http.ResponseWriter
	status  int
	started bool
}

func (f *firstWrite) Write(p []byte) (int, error) {
	if !f.started {
		f.started = true
		f.w.WriteHeader(f.status)
	}
	n, err := f.w.Write(p)
	if fl, ok := f.w.(http.Flusher); ok {
		fl.Flush()
	}
	return n, err
}

func parseRange(h string, size int64) (int64, int64, bool) {
	m := reRange.FindStringSubmatch(h)
	if m == nil || (m[1] == "" && m[2] == "") {
		return 0, 0, false
	}
	if m[1] == "" {
		n, err := strconv.ParseInt(m[2], 10, 64)
		if err != nil || n <= 0 {
			return 0, 0, false
		}
		return max(0, size-n), size - 1, true
	}
	a, err := strconv.ParseInt(m[1], 10, 64)
	if err != nil || a >= size {
		return 0, 0, false
	}
	b := size - 1
	if m[2] != "" {
		if b, err = strconv.ParseInt(m[2], 10, 64); err != nil || b < a {
			return 0, 0, false
		}
		b = min(b, size-1)
	}
	return a, b, true
}

// Panel ------------------------------------------------------------------------

// Item is a row as the panel shows it.
type Item struct {
	store.TelegramFile
	Phase     string `json:"phase,omitempty"`
	SentBytes int64  `json:"sentBytes"`
}

// Summary is the panel's Telegram tab.
type Summary struct {
	Configured  bool            `json:"configured"`
	Missing     []string        `json:"missing"`
	Settings    Settings        `json:"settings"`
	Watching    bool            `json:"watching"`
	Done        int             `json:"done"`
	Pending     int             `json:"pending"`
	Sending     int             `json:"sending"`
	Failed      int             `json:"failed"`
	BytesStored int64           `json:"bytesStored"`
	BotStatus   string          `json:"bot,omitempty"`
	Credentials CredentialsView `json:"credentials"`
	InProgress  []Item          `json:"inProgress"`
	Archived    []Item          `json:"archived"`
	FailedList  []Item          `json:"failedList"`
}

// Summary builds the panel's view.
func (s *Service) Summary(ctx context.Context) (*Summary, error) {
	out := &Summary{Configured: s.Configured(), Missing: s.conf().Missing, Settings: s.Settings(), Credentials: s.CredentialsView(ctx)}
	if out.Missing == nil {
		out.Missing = []string{}
	}
	counts, bytes, err := s.store.TelegramCounts(ctx)
	if err != nil {
		return nil, err
	}
	out.Done, out.Pending, out.Sending, out.Failed, out.BytesStored = counts[store.TelegramDone], counts[store.TelegramPending], counts[store.TelegramSending], counts[store.TelegramFailed], bytes
	out.Watching = s.watchingNow(ctx)
	s.mu.Lock()
	out.BotStatus = s.botStatus
	s.mu.Unlock()
	list := func(statuses []string, limit int) ([]Item, error) {
		rows, err := s.store.ListTelegramFiles(ctx, statuses, limit, 0)
		if err != nil {
			return nil, err
		}
		items := make([]Item, 0, len(rows))
		s.mu.Lock()
		defer s.mu.Unlock()
		for _, r := range rows {
			it := Item{TelegramFile: r}
			if p := s.progress[r.ID]; p != nil {
				it.Phase, it.SentBytes = p.Phase, p.Sent
				if p.Total > 0 {
					it.SizeBytes = p.Total
				}
			}
			items = append(items, it)
		}
		return items, nil
	}
	if out.InProgress, err = list([]string{store.TelegramSending, store.TelegramPending}, 100); err != nil {
		return nil, err
	}
	if out.Archived, err = list([]string{store.TelegramDone}, 300); err != nil {
		return nil, err
	}
	if out.FailedList, err = list([]string{store.TelegramFailed}, 100); err != nil {
		return nil, err
	}
	return out, nil
}

// Check tests the connection to the channel.
func (s *Service) Check(ctx context.Context) error {
	if !s.Configured() {
		return ErrDisabled
	}
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	if err := s.cl().Check(ctx); err != nil {
		return errors.New(s.redact(err))
	}
	return nil
}

func (s *Service) redact(err error) string {
	if err == nil {
		return ""
	}
	return Redact(err.Error(), s.conf().BotToken)
}

// Redact removes the bot token from a message.
func Redact(msg, token string) string {
	if token != "" {
		msg = strings.ReplaceAll(msg, token, "<token>")
	}
	return msg
}

func truncate(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}
