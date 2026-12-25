// Package telegram arquiva vídeos num canal do Telegram e toca de volta de lá.
//
// Envio: a fila pega um título por vez (nunca dois ao mesmo tempo), o ffmpeg
// monta um MP4 com o índice no começo (toca no Telegram sem baixar tudo), e o
// arquivo sobe para o canal pelo MTProto, como bot. Um vídeo maior que uma
// mensagem vai em partes cortadas por tempo: cada parte é um vídeo que toca
// sozinho no Telegram. Reprodução: cada pedido do player (com Range) é
// atendido puxando só aquele trecho do Telegram; as partes viram um MP4 só
// (package mp4join), sem gastar CPU. O menu do bot (/start, /catalogo) navega
// pelo que já está no canal e encaminha o vídeo.
//
// Arquive somente conteúdo próprio ou cujo contrato permita armazenamento e
// redistribuição.
package telegram

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/dhqdev/vision/backend/internal/mp4join"
	"github.com/dhqdev/vision/backend/internal/ramfile"
	"github.com/dhqdev/vision/backend/internal/store"
)

// ErrGone means the message is no longer in the channel.
var ErrGone = errors.New("o vídeo não está mais no canal do Telegram")

// ErrDisabled is returned while the archive is off or not configured.
var ErrDisabled = errors.New("arquivo do Telegram desligado")

// errPartsGone means Telegram no longer had the first pieces of a video when
// the last one arrived: it keeps them only for some time.
var errPartsGone = errors.New("o envio demorou e o Telegram descartou o começo do vídeo")

// partMissing is how Telegram says it (FILE_PART_7_MISSING: 7 is the argument).
const partMissing = "FILE_PART_MISSING"

// Video is an upload. The file may still be being made: it is read as it
// comes, and Ready is asked about the rest once all of it was sent.
type Video struct {
	Name    string
	Caption string
	File    *ramfile.File
	Width   int
	Height  int
	// Ready says the duration and gives the thumbnail; an error keeps the
	// video from being published.
	Ready func(ctx context.Context) (duration float64, thumb []byte, err error)
	// Pace waits before n more bytes are sent (the speed limit).
	Pace     func(ctx context.Context, n int) error
	Progress func(sent int64)
}

// Uploaded is a video published in the channel.
type Uploaded struct {
	MessageID int64
	Size      int64
	Duration  float64
}

// Client talks to Telegram (MTProto in production, a fake in tests).
type Client interface {
	Check(ctx context.Context) error
	Upload(ctx context.Context, v Video) (Uploaded, error)
	Size(ctx context.Context, msgID int64) (int64, error)
	Read(ctx context.Context, msgID, offset, length int64, w io.Writer) error
	Delete(ctx context.Context, msgID int64) error
	Close()
}

// PreparedPart is one MP4 on its way, in memory, sent while it is made.
type PreparedPart struct {
	File  *ramfile.File
	Ready func(ctx context.Context) (duration float64, thumb []byte, err error)
}

// Prepared is the video being made: one MP4, or more when it is bigger than
// one message (each part a video that plays alone, cut by time). It never
// touches the disk.
type Prepared struct {
	Count    int      // parts, as planned
	Size     int64    // about how many bytes in all (0: unknown)
	Audio    []string // languages of its audio tracks (see store.TelegramFile)
	Width    int
	Height   int
	Duration float64
	// Next returns the parts in order, then io.EOF.
	Next func(ctx context.Context) (*PreparedPart, error)
	// Finish says whether the video is whole after the last part was sent. It
	// returns the film as one MP4 over the parts: kept so the first play does
	// not read their headers from Telegram (nil: it will).
	Finish func(ctx context.Context) (*mp4join.Layout, error)
	Close  func()
}

// PrepareOptions say how the video is prepared.
type PrepareOptions struct {
	MaxPart int64 // biggest MP4 one message takes
	Convert bool  // may encode video that is not H.264/HEVC (heavy)
	Try     int   // times it was made and a part passed MaxPart (ramfile.ErrTooBig)
	// Original goes to the source of the row even when the video could be
	// taken from the channel (old parts being redone).
	Original bool
	// Alone does not wait for who is watching the same source: it went too
	// slowly and Telegram let go of what had been sent (errPartsGone).
	Alone bool
}

// Preparer starts making the stream saved with the row into MP4.
type Preparer func(ctx context.Context, f *store.TelegramFile, o PrepareOptions) (*Prepared, error)

// Settings are changed in the panel.
type Settings struct {
	Enabled   bool `json:"enabled"`
	LimitMbps int  `json:"limitMbps"` // upload speed cap (0: no cap)
	// Upload speed cap while someone is watching (0: no cap).
	WatchLimitMbps int  `json:"watchLimitMbps"`
	Auto           bool `json:"auto"` // archives what people watch, as soon as they press play
	Bot            bool `json:"bot"`  // the bot menu (/start, /catalogo)
	// Convert lets video that is not H.264 or HEVC be encoded to H.264 (it
	// takes the CPU for hours); off, such a source is not archived.
	Convert bool `json:"convert"`
}

// SettingsPatch changes some settings (nil fields stay).
type SettingsPatch struct {
	Enabled        *bool `json:"enabled"`
	LimitMbps      *int  `json:"limitMbps"`
	WatchLimitMbps *int  `json:"watchLimitMbps"`
	Auto           *bool `json:"auto"`
	Bot            *bool `json:"bot"`
	Convert        *bool `json:"convert"`
}

const settingsKey = "telegram_settings"

func defaultSettings() Settings {
	// With no cap at all, a film nobody is watching any more would go as fast
	// as the network allows, which takes the whole CPU of a small server.
	return Settings{Enabled: true, Auto: true, Bot: true, LimitMbps: 50, WatchLimitMbps: 20}
}

// Config of the service.
type Config struct {
	BotToken   string
	ChannelID  string // Bot API format (-100...)
	APIID      int
	APIHash    string
	MaxBytes   int64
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
	watchVal    bool
	watchAt     time.Time
	curID       int64
	botStatus   string
	botOffset   int64
	stop        context.CancelFunc
	done        chan struct{}
	wake        chan struct{}
	pollEvery   time.Duration
	watchingNow func(ctx context.Context) bool
	linguist    Linguist
	reads       map[int64]*fileReads
	layouts     layoutCache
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
		wake: make(chan struct{}, 1), pollEvery: 5 * time.Second,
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
func (s *Service) Update(ctx context.Context, p SettingsPatch) (Settings, error) {
	s.mu.Lock()
	n := s.settings
	if p.Enabled != nil {
		n.Enabled = *p.Enabled
	}
	if p.LimitMbps != nil {
		n.LimitMbps = min(max(*p.LimitMbps, 0), 1000)
	}
	if p.WatchLimitMbps != nil {
		n.WatchLimitMbps = min(max(*p.WatchLimitMbps, 0), 1000)
	}
	if p.Auto != nil {
		n.Auto = *p.Auto
	}
	if p.Bot != nil {
		n.Bot = *p.Bot
	}
	if p.Convert != nil {
		n.Convert = *p.Convert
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
	// Videos sent before parts were videos of their own (the 2nd part was a
	// loose ".002" file in the channel) are redone, from the channel itself.
	if n, err := s.store.RequeueLegacyTelegramParts(ctx); err == nil && n > 0 {
		s.log.Info("telegram: refazendo vídeos em partes antigas", "videos", n)
	}
	go func() {
		defer close(s.done)
		var wg sync.WaitGroup
		wg.Go(func() { s.queue(ctx) })
		wg.Go(func() { s.botLoop(ctx) })
		wg.Go(func() { s.learnAudio(ctx) })
		wg.Go(func() { s.housekeeping(ctx) })
		wg.Wait()
	}()
}

// housekeeping frees what nobody uses any more.
func (s *Service) housekeeping(ctx context.Context) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for n := 1; ; n++ {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s.layouts.trim()
			s.forgetReads()
			if n%10 == 0 && s.Active() {
				s.tidy(ctx)
			}
		}
	}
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
	// Version is the audio the source gives: "pt-BR", "original" or another
	// language ("es"...). Original is the title's own language, when known.
	Version  string
	Original string

	content string // when it is not the title's first copy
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
		ContentID: cmp.Or(q.content, contentID(q.ItemType, q.VideoID)), Original: q.Original, ItemType: q.ItemType, ItemID: q.ItemID, VideoID: q.VideoID,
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
	if err := s.store.RetryTelegramFile(ctx, id); err != nil {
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
	if c := s.cl(); s.Configured() && c != nil {
		s.deleteParts(ctx, f.Pieces())
	}
	return s.store.DeleteTelegramFile(ctx, id)
}

func (s *Service) queue(ctx context.Context) {
	for {
		if s.Active() {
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
	// Someone watching never holds back or stops an upload.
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
		_ = s.store.FailTelegramFile(context.WithoutCancel(parent), f.ID, msg)
	}
}

// maxTries is how many times a video is made again in more parts.
const maxTries = 4

func (s *Service) send(ctx context.Context, f *store.TelegramFile) error {
	o := PrepareOptions{MaxPart: s.conf().MaxBytes, Convert: s.Settings().Convert}
	for {
		err := s.sendOnce(ctx, f, o)
		switch {
		case err == nil || ctx.Err() != nil:
			return err
		case errors.Is(err, ramfile.ErrTooBig) && o.Try < maxTries:
			o.Try++
			s.log.Info("telegram: a parte passou do limite; refazendo em mais partes", "id", f.ID, "title", f.Title)
		case errors.Is(err, errPartsGone) && !o.Alone:
			o.Alone = true
			s.log.Info("telegram: o envio demorou e o Telegram descartou o começo; refazendo sem esperar quem assiste", "id", f.ID, "title", f.Title)
		case f.LegacyParts() && !o.Original:
			o.Original, o.Try = true, 0
			s.log.Warn("telegram: não deu para refazer a partir do canal; usando a fonte original", "id", f.ID, "err", s.redact(err))
		default:
			return err
		}
	}
}

// sendOnce makes the video and sends it at the same time, part by part.
// What was sent leaves the channel again when something goes wrong.
func (s *Service) sendOnce(ctx context.Context, f *store.TelegramFile, o PrepareOptions) (err error) {
	s.setProgress(f.ID, "preparando", 0, 0)
	p, err := s.prepare(ctx, f, o)
	if err != nil {
		return err
	}
	defer p.Close()
	if p.Width <= 0 || p.Height <= 0 {
		return errors.New("não deu para ler a largura e a altura do vídeo")
	}
	audio, allAudio := p.Audio, true
	if f.LegacyParts() && !o.Original { // redone from the channel: the audio it had
		audio, allAudio = f.Audio, f.AllAudio
	}
	about := f.Title
	if len(audio) > 0 {
		names := make([]string, len(audio))
		for i, l := range audio {
			names[i] = languageName(l)
		}
		about += " · " + strings.Join(names, " + ")
	}
	var parts []store.TelegramPart
	var total int64
	defer func() {
		if err != nil { // half a video is no use
			s.deleteParts(context.WithoutCancel(ctx), parts)
		}
	}()
	for {
		part, err := p.Next(ctx)
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return err
		}
		// Bigger than one message: each part is a video of its own in the
		// channel ("parte 1 de 2"…), and the app plays them joined.
		name, caption := fileName(f.Title), about
		if p.Count > 1 {
			name = fileName(fmt.Sprintf("%s (parte %d de %d)", f.Title, len(parts)+1, p.Count))
			caption += fmt.Sprintf(" · parte %d de %d", len(parts)+1, p.Count)
		}
		base := total
		up, err := s.cl().Upload(ctx, Video{
			Name: name, Caption: caption, File: part.File, Width: p.Width, Height: p.Height, Ready: part.Ready, Pace: s.throttle().wait,
			Progress: func(sent int64) { s.setProgress(f.ID, "enviando", base+sent, max(p.Size, base+sent)) },
		})
		if err != nil {
			return err
		}
		parts = append(parts, store.TelegramPart{MessageID: up.MessageID, Size: up.Size, Duration: up.Duration})
		total += up.Size
	}
	if len(parts) == 0 {
		return errors.New("o preparo não gerou nenhum vídeo")
	}
	joined, err := p.Finish(ctx)
	if err != nil {
		return err
	}
	if len(parts) == 1 {
		parts[0].Duration = 0 // one MP4: nothing to join
	}
	old := f.Pieces()
	done := store.TelegramUpload{Parts: parts, Audio: audio, AllAudio: allAudio, Width: p.Width, Height: p.Height, Duration: int(p.Duration)}
	if err := s.store.FinishTelegramFile(context.WithoutCancel(ctx), f.ID, done); err != nil {
		return err
	}
	s.layouts.drop(f.ID)
	if joined != nil {
		s.layouts.put(layoutKey(f.ID, parts, 0), joined)
	}
	// Re-sent: the old video stays until the new one is there, then goes.
	if len(old) > 0 && old[0].MessageID != parts[0].MessageID {
		s.deleteParts(context.WithoutCancel(ctx), old)
	}
	s.log.Info("telegram: vídeo arquivado", "id", f.ID, "title", f.Title, "bytes", total, "parts", len(parts), "audio", audio)
	s.tidy(context.WithoutCancel(ctx))
	return nil
}

// deleteParts removes the messages of a video from the channel.
func (s *Service) deleteParts(ctx context.Context, parts []store.TelegramPart) {
	for _, p := range parts {
		if err := s.cl().Delete(ctx, p.MessageID); err != nil {
			s.log.Warn("telegram: não deu para apagar a mensagem do canal", "message", p.MessageID, "err", s.redact(err))
		}
	}
}

// throttle caps the upload speed: the panel's limit always, and the "while
// someone watches" one when there is someone watching (so the upload does
// not take the bandwidth of who is watching).
func (s *Service) throttle() *throttled {
	return &throttled{limit: s.uploadLimit, start: time.Now()}
}

// uploadLimit is the current cap in bytes per second (0: none).
func (s *Service) uploadLimit() int64 {
	set := s.Settings()
	limit := set.LimitMbps
	if set.WatchLimitMbps > 0 && s.watchingCached() && (limit == 0 || set.WatchLimitMbps < limit) {
		limit = set.WatchLimitMbps
	}
	return int64(limit) * 125_000
}

// watchingCached asks whether someone is watching at most every few seconds
// (the upload asks on every chunk).
func (s *Service) watchingCached() bool {
	s.mu.Lock()
	if time.Since(s.watchAt) < 5*time.Second {
		w := s.watchVal
		s.mu.Unlock()
		return w
	}
	s.mu.Unlock()
	w := s.watchingNow(context.Background())
	s.mu.Lock()
	s.watchVal, s.watchAt = w, time.Now()
	s.mu.Unlock()
	return w
}

func (s *Service) setProgress(id int64, phase string, sent, total int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if p := s.progress[id]; p != nil {
		p.Phase, p.Sent, p.Total = phase, sent, total
	}
}

// throttled caps the speed at limit() bytes per second (read on every call,
// so a change in the panel takes effect at once).
type throttled struct {
	limit func() int64

	mu    sync.Mutex
	start time.Time
	sent  int64
	last  int64
}

// wait blocks until n more bytes may go.
func (t *throttled) wait(ctx context.Context, n int) error {
	l := t.limit()
	t.mu.Lock()
	if l != t.last {
		// The cap changed (someone started or stopped watching): count anew.
		t.start, t.sent, t.last = time.Now(), 0, l
	}
	t.sent += int64(n)
	var d time.Duration
	if l > 0 {
		d = time.Duration(float64(t.sent)/float64(l)*float64(time.Second)) - time.Since(t.start)
	} else {
		t.start, t.sent = time.Now(), 0
	}
	t.mu.Unlock()
	if d <= 0 {
		return ctx.Err()
	}
	select {
	case <-time.After(min(d, 5*time.Second)):
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

var reUnsafeName = regexp.MustCompile(`[^\p{L}\p{N} ._()\-]+`)

func fileName(title string) string {
	n := strings.Join(strings.Fields(reUnsafeName.ReplaceAllString(title, " ")), " ")
	if n == "" {
		n = "video"
	}
	return truncate(n, 120) + ".mp4"
}

// Playback ---------------------------------------------------------------------

var reRange = regexp.MustCompile(`^bytes=(\d*)-(\d*)$`)

// ServeFile plays an archived video, pulling from Telegram only the range the
// player asked for (nothing is written to disk). ?audio=N plays the audio
// track N of the file instead of the first one.
func (s *Service) ServeFile(w http.ResponseWriter, r *http.Request, id int64) {
	if !s.Active() {
		http.Error(w, "arquivo do Telegram desligado", http.StatusServiceUnavailable)
		return
	}
	f, err := s.store.GetTelegramFile(r.Context(), id)
	// A video being sent again still plays from its old messages.
	if err != nil || f.MessageID <= 0 {
		http.Error(w, "vídeo não encontrado no arquivo do Telegram", http.StatusNotFound)
		return
	}
	defer s.reading(f.ID)()
	parts := f.Pieces()
	if len(parts) == 1 && parts[0].Size <= 0 {
		if parts[0].Size, err = s.cl().Size(r.Context(), f.MessageID); err != nil {
			s.readFailed(w, r, f, err)
			return
		}
	}
	var size int64
	for _, p := range parts {
		size += p.Size
	}
	read := func(ctx context.Context, start, length int64, w io.Writer) error {
		return s.readParts(ctx, parts, start, length, w)
	}
	if !f.LegacyParts() {
		audio, _ := strconv.Atoi(r.URL.Query().Get("audio"))
		l, err := s.layout(r.Context(), f, audio)
		if err != nil && audio > 0 && errors.Is(err, mp4join.ErrFormat) {
			l, err = s.layout(r.Context(), f, 0)
		}
		switch {
		case err == nil:
			size = l.Size
			read = func(ctx context.Context, start, length int64, w io.Writer) error {
				return l.ReadAt(start, length, w, func(i int, off, n int64, w io.Writer) error {
					return s.cl().Read(ctx, parts[i].MessageID, off, n, w)
				})
			}
		case f.Joined() || !errors.Is(err, mp4join.ErrFormat):
			s.readFailed(w, r, f, err)
			return
		}
		// Otherwise it is not an MP4 this server can index: it goes as it is.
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
	if err := read(r.Context(), start, length, fw); err != nil {
		if !fw.started {
			h.Del("Content-Length")
			h.Del("Content-Range")
			s.readFailed(w, r, f, err)
			return
		}
		if errors.Is(err, ErrGone) {
			s.lost(r.Context(), f) // the next request gets a 404 and the player goes to another source
		} else if r.Context().Err() == nil {
			s.log.Warn("telegram: leitura parou no meio", "id", f.ID, "err", s.redact(err))
		}
	}
}

// readParts writes length bytes from offset start of the video, as if its
// parts were one file: each part gives the stretch that falls in it (the old
// parts, pieces of one MP4; the others go through layout).
func (s *Service) readParts(ctx context.Context, parts []store.TelegramPart, start, length int64, w io.Writer) error {
	var base int64
	for _, p := range parts {
		if length <= 0 {
			return nil
		}
		if start < base+p.Size {
			off := start - base
			n := min(length, p.Size-off)
			if err := s.cl().Read(ctx, p.MessageID, off, n, w); err != nil {
				return err
			}
			start, length = start+n, length-n
		}
		base += p.Size
	}
	if length > 0 {
		return io.ErrUnexpectedEOF
	}
	return nil
}

func (s *Service) readFailed(w http.ResponseWriter, r *http.Request, f *store.TelegramFile, err error) {
	if errors.Is(err, ErrGone) {
		s.lost(r.Context(), f)
		http.Error(w, ErrGone.Error(), http.StatusNotFound)
		return
	}
	if r.Context().Err() != nil {
		return
	}
	s.log.Warn("telegram: não deu para abrir o vídeo", "id", f.ID, "err", s.redact(err))
	http.Error(w, "não foi possível abrir o vídeo no Telegram", http.StatusBadGateway)
}

// lost is a video deleted from the channel by hand: it is sent again from the
// original source and, until then, it is not offered.
func (s *Service) lost(ctx context.Context, f *store.TelegramFile) {
	s.layouts.drop(f.ID)
	_ = s.store.LostTelegramFile(context.WithoutCancel(ctx), f.ID, "O vídeo foi apagado do canal; enviando de novo.")
	s.poke()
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
	Position  int    `json:"position,omitempty"` // place in the queue (pending only)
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
	// One video at a time: the one being sent first, then the queue in the
	// order it will go.
	sort.SliceStable(out.InProgress, func(i, j int) bool {
		a, b := out.InProgress[i], out.InProgress[j]
		if (a.Status == store.TelegramSending) != (b.Status == store.TelegramSending) {
			return a.Status == store.TelegramSending
		}
		if !a.CreatedAt.Equal(b.CreatedAt) {
			return a.CreatedAt.Before(b.CreatedAt)
		}
		return a.ID < b.ID
	})
	pos := 0
	for i := range out.InProgress {
		if out.InProgress[i].Status == store.TelegramPending {
			pos++
			out.InProgress[i].Position = pos
		}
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
