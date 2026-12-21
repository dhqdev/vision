package streaming

import (
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"sync"
	"time"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/metainfo"
	"github.com/anacrolix/torrent/storage"
	"golang.org/x/time/rate"
)

// DefaultTrackers are added to every torrent to speed up peer discovery
// (Stremio's server does the same through peerSearch sources).
var DefaultTrackers = []string{
	"udp://tracker.opentrackr.org:1337/announce",
	"udp://open.demonii.com:1337/announce",
	"udp://open.stealth.si:80/announce",
	"udp://tracker.torrent.eu.org:451/announce",
	"udp://exodus.desync.com:6969/announce",
	"udp://explodie.org:6969/announce",
	"udp://tracker.dler.org:6969/announce",
	"udp://tracker.openbittorrent.com:6969/announce",
}

// TorrentConfig configures the engine.
type TorrentConfig struct {
	DataDir     string
	ListenPort  int
	NoUpload    bool
	UploadLimit int64 // bytes per second sent to peers (0: no cap)
	MaxConns    int
	IdleTimeout time.Duration
	MetaTimeout time.Duration
	MaxCache    int64
	KeepFiles   bool
	Readahead   int64
}

// Errors.
var (
	ErrInvalidInfoHash = errors.New("invalid info hash")
	ErrMetaTimeout     = errors.New("timed out fetching torrent metadata (no peers?)")
	ErrFileNotFound    = errors.New("file index out of range")
)

type torrentEntry struct {
	t          *torrent.Torrent
	st         storage.ClientImplCloser
	dir        string
	added      time.Time
	lastActive time.Time
	readers    int
	lastBytes  int64
	lastSample time.Time
	rate       float64
}

// TorrentEngine streams files out of torrents.
type TorrentEngine struct {
	cfg     TorrentConfig
	client  *torrent.Client
	log     *slog.Logger
	mu      sync.Mutex
	entries map[string]*torrentEntry
	stop    chan struct{}
	stopped sync.Once
	// warming holds the torrents being prepared ahead of a play (Prewarm).
	warming map[string]bool
}

// MaxPrewarms caps how many torrents are prepared ahead of a play at once.
const MaxPrewarms = 4

// PrewarmBytes is how much of the start of the file is fetched ahead of a
// play: enough for the player to start at once, little enough to not weigh
// when nobody plays it (the idle janitor drops it after IdleTimeout).
const PrewarmBytes = 12 << 20

// Prewarm prepares a torrent before anybody asks for it: it fetches the
// metadata and the first and last pieces of the chosen file in the
// background. The page of a title asks for its streams as it opens, so by the
// time the viewer presses play the player gets bytes at once instead of
// waiting seconds for peers and metadata. It returns at once; a torrent that
// is already active or being prepared, or too many at once, is skipped.
func (e *TorrentEngine) Prewarm(ihHex string, fileIdx, season, episode int, trackers []string) {
	ihHex = NormalizeInfoHash(ihHex)
	if ihHex == "" {
		return
	}
	e.mu.Lock()
	if e.warming == nil {
		e.warming = map[string]bool{}
	}
	en, active := e.entries[ihHex]
	playing := active && en.readers > 0
	if playing || e.warming[ihHex] || len(e.warming) >= MaxPrewarms {
		e.mu.Unlock()
		return
	}
	e.warming[ihHex] = true
	e.mu.Unlock()
	go func() {
		defer func() {
			e.mu.Lock()
			delete(e.warming, ihHex)
			e.mu.Unlock()
		}()
		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()
		go func() {
			select {
			case <-e.stop:
				cancel()
			case <-ctx.Done():
			}
		}()
		en, err := e.add(ctx, ihHex, trackers)
		if err != nil {
			return
		}
		f, _, err := selectFile(en.t, fileIdx, season, episode)
		if err != nil {
			return
		}
		prioritizeEdges(f)
		f.Torrent().DownloadPieces(f.BeginPieceIndex(), min(f.EndPieceIndex(), f.BeginPieceIndex()+piecesFor(f, PrewarmBytes)))
		e.log.Debug("torrent prewarmed", "infoHash", ihHex, "file", f.DisplayPath())
	}()
}

// piecesFor is how many pieces of the file hold n bytes (at least 2).
func piecesFor(f *torrent.File, n int64) int {
	pl := f.Torrent().Info().PieceLength
	if pl <= 0 {
		return 2
	}
	return max(2, int((n+pl-1)/pl))
}

// NewTorrentEngine starts a BitTorrent client.
func NewTorrentEngine(cfg TorrentConfig, log *slog.Logger) (*TorrentEngine, error) {
	if cfg.Readahead <= 0 {
		cfg.Readahead = 16 << 20
	}
	if err := os.MkdirAll(cfg.DataDir, 0o755); err != nil {
		return nil, err
	}
	tc := torrent.NewDefaultClientConfig()
	tc.DataDir = cfg.DataDir
	tc.ListenPort = cfg.ListenPort
	tc.NoUpload = cfg.NoUpload
	tc.Seed = false
	// Sending to other peers takes CPU and bandwidth: a little keeps the
	// peers giving back, more only weighs on the server.
	if cfg.UploadLimit > 0 && !cfg.NoUpload {
		tc.UploadRateLimiter = rate.NewLimiter(rate.Limit(cfg.UploadLimit), int(max(cfg.UploadLimit, 1<<20)))
	}
	if cfg.MaxConns > 0 {
		tc.EstablishedConnsPerTorrent = cfg.MaxConns
	}
	tc.Slogger = log.With("component", "torrent")
	// Storage is created per torrent (see Open) so dropped torrents never leave
	// stale piece-completion records behind.
	tc.DefaultStorage = storage.NewFileOpts(storage.NewFileClientOpts{
		ClientBaseDir:   cfg.DataDir,
		PieceCompletion: storage.NewMapPieceCompletion(),
		TorrentDirMaker: func(base string, _ *metainfo.Info, ih metainfo.Hash) string {
			return filepath.Join(base, ih.HexString())
		},
	})
	cl, err := torrent.NewClient(tc)
	if err != nil {
		return nil, err
	}
	e := &TorrentEngine{cfg: cfg, client: cl, log: log, entries: map[string]*torrentEntry{}, stop: make(chan struct{})}
	go e.janitor()
	return e, nil
}

// Close stops the engine.
func (e *TorrentEngine) Close() {
	e.stopped.Do(func() {
		close(e.stop)
		e.mu.Lock()
		for ih, en := range e.entries {
			e.dropLocked(ih, en)
		}
		e.mu.Unlock()
		e.client.Close()
	})
}

// ListenPort returns the BitTorrent port actually bound.
func (e *TorrentEngine) ListenPort() int { return e.client.LocalPort() }

func (e *TorrentEngine) add(ctx context.Context, ihHex string, trackers []string) (*torrentEntry, error) {
	ihHex = NormalizeInfoHash(ihHex)
	if ihHex == "" {
		return nil, ErrInvalidInfoHash
	}
	var ih metainfo.Hash
	if _, err := hex.Decode(ih[:], []byte(ihHex)); err != nil {
		return nil, ErrInvalidInfoHash
	}
	e.mu.Lock()
	en, ok := e.entries[ihHex]
	if !ok {
		dir := filepath.Join(e.cfg.DataDir, ihHex)
		st := storage.NewFileOpts(storage.NewFileClientOpts{
			ClientBaseDir:   dir,
			PieceCompletion: storage.NewMapPieceCompletion(),
			TorrentDirMaker: func(base string, _ *metainfo.Info, _ metainfo.Hash) string { return base },
		})
		t, _ := e.client.AddTorrentOpt(torrent.AddTorrentOpts{InfoHash: ih, Storage: st})
		en = &torrentEntry{t: t, st: st, dir: dir, added: time.Now(), lastActive: time.Now()}
		e.entries[ihHex] = en
	}
	en.lastActive = time.Now()
	e.mu.Unlock()

	all := append(append([]string{}, trackers...), DefaultTrackers...)
	tiers := make([][]string, 0, len(all))
	for _, tr := range all {
		tiers = append(tiers, []string{tr})
	}
	en.t.AddTrackers(tiers)

	mctx, cancel := context.WithTimeout(ctx, e.cfg.MetaTimeout)
	defer cancel()
	select {
	case <-en.t.GotInfo():
		return en, nil
	case <-mctx.Done():
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, ErrMetaTimeout
	}
}

// FileInfo describes a file inside a torrent.
type FileInfo struct {
	Index     int     `json:"index"`
	Path      string  `json:"path"`
	Name      string  `json:"name"`
	Length    int64   `json:"length"`
	Completed int64   `json:"completed"`
	Progress  float64 `json:"progress"`
	IsVideo   bool    `json:"isVideo"`
}

func filesOf(t *torrent.Torrent) []FileInfo {
	out := []FileInfo{}
	for i, f := range t.Files() {
		done := f.BytesCompleted()
		p := 0.0
		if f.Length() > 0 {
			p = float64(done) / float64(f.Length())
		}
		out = append(out, FileInfo{Index: i, Path: f.DisplayPath(), Name: filepath.Base(f.DisplayPath()), Length: f.Length(),
			Completed: done, Progress: p, IsVideo: IsVideo(f.DisplayPath())})
	}
	return out
}

// selectFile resolves fileIdx (-1 = guess with season/episode).
func selectFile(t *torrent.Torrent, fileIdx, season, episode int) (*torrent.File, int, error) {
	files := t.Files()
	if fileIdx >= 0 {
		if fileIdx >= len(files) {
			return nil, 0, ErrFileNotFound
		}
		return files[fileIdx], fileIdx, nil
	}
	list := make([]TorrentFile, len(files))
	for i, f := range files {
		list[i] = TorrentFile{Path: f.DisplayPath(), Length: f.Length()}
	}
	idx := GuessFileIdx(list, season, episode)
	if idx < 0 {
		return nil, 0, ErrFileNotFound
	}
	return files[idx], idx, nil
}

// ServeFile streams a torrent file with HTTP range support.
func (e *TorrentEngine) ServeFile(w http.ResponseWriter, r *http.Request, ihHex string, fileIdx, season, episode int, trackers []string) {
	en, err := e.add(r.Context(), ihHex, trackers)
	if err != nil {
		status := http.StatusBadGateway
		if errors.Is(err, ErrInvalidInfoHash) {
			status = http.StatusBadRequest
		} else if errors.Is(err, ErrMetaTimeout) {
			status = http.StatusGatewayTimeout
		}
		http.Error(w, err.Error(), status)
		return
	}
	f, idx, err := selectFile(en.t, fileIdx, season, episode)
	if err != nil {
		http.Error(w, err.Error(), http.StatusNotFound)
		return
	}
	e.acquire(ihHex)
	defer e.release(ihHex)

	prioritizeEdges(f)
	rd := f.NewReader()
	defer rd.Close()
	rd.SetContext(r.Context())
	rd.SetResponsive()
	// The seek-bar preview (?preview=1) reads one frame here and there: a
	// small readahead keeps it from pulling megabytes away from the playback.
	if r.URL.Query().Get("preview") == "1" {
		rd.SetReadahead(1 << 20)
	} else {
		rd.SetReadahead(e.cfg.Readahead)
	}

	name := filepath.Base(f.DisplayPath())
	w.Header().Set("Content-Type", ContentTypeFor(name))
	w.Header().Set("Content-Disposition", fmt.Sprintf("inline; filename=%q", name))
	w.Header().Set("X-Vision-File-Index", strconv.Itoa(idx))
	w.Header().Set("X-Vision-File-Name", name)
	w.Header().Set("transferMode.dlna.org", "Streaming")
	http.ServeContent(w, r, name, time.Time{}, &activityReader{ReadSeeker: rd, touch: func() { e.touch(ihHex) }})
}

// prioritizeEdges downloads the first and last pieces of the file first: MP4
// moov atoms and Matroska cues often live at the end, and players probe both.
func prioritizeEdges(f *torrent.File) {
	begin, end := f.BeginPieceIndex(), f.EndPieceIndex()
	t := f.Torrent()
	for _, i := range []int{begin, begin + 1, end - 2, end - 1} {
		if i >= begin && i < end {
			t.Piece(i).SetPriority(torrent.PiecePriorityNow)
		}
	}
}

type activityReader struct {
	io.ReadSeeker
	touch func()
	n     int
}

func (a *activityReader) Read(p []byte) (int, error) {
	n, err := a.ReadSeeker.Read(p)
	if a.n++; a.n%64 == 0 {
		a.touch()
	}
	return n, err
}

// OpenSubtitlesHash computes the OpenSubtitles hash of a torrent file.
func (e *TorrentEngine) OpenSubtitlesHash(ctx context.Context, ihHex string, fileIdx, season, episode int, trackers []string) (string, int64, string, error) {
	en, err := e.add(ctx, ihHex, trackers)
	if err != nil {
		return "", 0, "", err
	}
	f, _, err := selectFile(en.t, fileIdx, season, episode)
	if err != nil {
		return "", 0, "", err
	}
	e.acquire(ihHex)
	defer e.release(ihHex)
	rd := f.NewReader()
	defer rd.Close()
	rd.SetContext(ctx)
	rd.SetResponsive()
	h, err := OpenSubtitlesHash(rd, f.Length())
	return h, f.Length(), filepath.Base(f.DisplayPath()), err
}

func (e *TorrentEngine) acquire(ih string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if en, ok := e.entries[ih]; ok {
		en.readers++
		en.lastActive = time.Now()
	}
}

func (e *TorrentEngine) release(ih string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if en, ok := e.entries[ih]; ok {
		en.readers--
		en.lastActive = time.Now()
	}
}

func (e *TorrentEngine) touch(ih string) {
	e.mu.Lock()
	if en, ok := e.entries[ih]; ok {
		en.lastActive = time.Now()
	}
	e.mu.Unlock()
}

// TorrentStats is the public state of a torrent.
type TorrentStats struct {
	InfoHash      string     `json:"infoHash"`
	Name          string     `json:"name"`
	HasMetadata   bool       `json:"hasMetadata"`
	Length        int64      `json:"length"`
	Completed     int64      `json:"completed"`
	Progress      float64    `json:"progress"`
	DownloadSpeed float64    `json:"downloadSpeed"`
	Uploaded      int64      `json:"uploaded"`
	Downloaded    int64      `json:"downloaded"`
	Peers         int        `json:"peers"`
	ActivePeers   int        `json:"activePeers"`
	Seeders       int        `json:"seeders"`
	Readers       int        `json:"readers"`
	AddedAt       time.Time  `json:"addedAt"`
	LastActiveAt  time.Time  `json:"lastActiveAt"`
	Files         []FileInfo `json:"files,omitempty"`
}

func (e *TorrentEngine) statsLocked(ih string, en *torrentEntry, withFiles bool) TorrentStats {
	t := en.t
	st := t.Stats()
	s := TorrentStats{
		InfoHash: ih, Name: t.Name(), Readers: en.readers, AddedAt: en.added, LastActiveAt: en.lastActive,
		Peers: st.TotalPeers, ActivePeers: st.ActivePeers, Seeders: st.ConnectedSeeders,
		Downloaded: st.BytesReadUsefulData.Int64(), Uploaded: st.BytesWrittenData.Int64(), DownloadSpeed: en.rate,
	}
	select {
	case <-t.GotInfo():
		s.HasMetadata = true
		s.Length = t.Length()
		s.Completed = t.BytesCompleted()
		if s.Length > 0 {
			s.Progress = float64(s.Completed) / float64(s.Length)
		}
		if withFiles {
			s.Files = filesOf(t)
		}
	default:
	}
	return s
}

// Stats returns the state of one torrent.
func (e *TorrentEngine) Stats(ih string) (TorrentStats, bool) {
	ih = NormalizeInfoHash(ih)
	e.mu.Lock()
	defer e.mu.Unlock()
	en, ok := e.entries[ih]
	if !ok {
		return TorrentStats{}, false
	}
	return e.statsLocked(ih, en, true), true
}

// Inspect adds a torrent (waiting for metadata) and returns its files.
func (e *TorrentEngine) Inspect(ctx context.Context, ih string, trackers []string) (TorrentStats, error) {
	if _, err := e.add(ctx, ih, trackers); err != nil {
		return TorrentStats{}, err
	}
	s, _ := e.Stats(ih)
	return s, nil
}

// List returns every active torrent.
func (e *TorrentEngine) List() []TorrentStats {
	e.mu.Lock()
	defer e.mu.Unlock()
	out := make([]TorrentStats, 0, len(e.entries))
	for ih, en := range e.entries {
		out = append(out, e.statsLocked(ih, en, false))
	}
	sort.Slice(out, func(i, j int) bool { return out[i].LastActiveAt.After(out[j].LastActiveAt) })
	return out
}

// Remove drops a torrent and deletes its data unless KeepFiles is set.
func (e *TorrentEngine) Remove(ih string) bool {
	ih = NormalizeInfoHash(ih)
	e.mu.Lock()
	defer e.mu.Unlock()
	en, ok := e.entries[ih]
	if !ok {
		return false
	}
	e.dropLocked(ih, en)
	return true
}

func (e *TorrentEngine) dropLocked(ih string, en *torrentEntry) {
	en.t.Drop()
	if en.st != nil {
		_ = en.st.Close()
	}
	delete(e.entries, ih)
	if !e.cfg.KeepFiles {
		e.removeDir(en.dir)
	}
	e.log.Info("torrent dropped", "infoHash", ih)
}

func (e *TorrentEngine) removeDir(dir string) {
	rel, err := filepath.Rel(e.cfg.DataDir, dir)
	if err != nil || rel == "." || rel == ".." || filepath.IsAbs(rel) || len(rel) >= 2 && rel[:2] == ".." {
		return // never delete outside the torrent directory
	}
	if err := os.RemoveAll(dir); err != nil {
		e.log.Warn("could not delete torrent data", "dir", dir, "err", err)
	}
}

func (e *TorrentEngine) janitor() {
	tick := time.NewTicker(15 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-e.stop:
			return
		case now := <-tick.C:
			e.mu.Lock()
			for ih, en := range e.entries {
				st := en.t.Stats()
				b := st.BytesReadUsefulData.Int64()
				if !en.lastSample.IsZero() {
					if dt := now.Sub(en.lastSample).Seconds(); dt > 0 {
						en.rate = float64(b-en.lastBytes) / dt
					}
				}
				en.lastBytes, en.lastSample = b, now
				if en.readers <= 0 && now.Sub(en.lastActive) > e.cfg.IdleTimeout {
					e.dropLocked(ih, en)
				}
			}
			e.mu.Unlock()
			e.enforceCacheLimit()
		}
	}
}

// enforceCacheLimit deletes data of inactive torrents (oldest first) when the
// torrent directory grows beyond MaxCache.
func (e *TorrentEngine) enforceCacheLimit() {
	if e.cfg.MaxCache <= 0 {
		return
	}
	entries, err := os.ReadDir(e.cfg.DataDir)
	if err != nil {
		return
	}
	type dirInfo struct {
		name string
		size int64
		mod  time.Time
	}
	var dirs []dirInfo
	var total int64
	for _, d := range entries {
		if !d.IsDir() {
			continue
		}
		var size int64
		var mod time.Time
		_ = filepath.WalkDir(filepath.Join(e.cfg.DataDir, d.Name()), func(_ string, de os.DirEntry, err error) error {
			if err == nil && !de.IsDir() {
				if fi, err := de.Info(); err == nil {
					size += fi.Size()
					if fi.ModTime().After(mod) {
						mod = fi.ModTime()
					}
				}
			}
			return nil
		})
		total += size
		dirs = append(dirs, dirInfo{d.Name(), size, mod})
	}
	if total <= e.cfg.MaxCache {
		return
	}
	sort.Slice(dirs, func(i, j int) bool { return dirs[i].mod.Before(dirs[j].mod) })
	e.mu.Lock()
	defer e.mu.Unlock()
	for _, d := range dirs {
		if total <= e.cfg.MaxCache {
			break
		}
		if en, active := e.entries[d.name]; active {
			if en.readers > 0 {
				continue
			}
			e.dropLocked(d.name, en)
			if e.cfg.KeepFiles {
				e.removeDir(en.dir)
			}
		} else {
			e.removeDir(filepath.Join(e.cfg.DataDir, d.name))
		}
		total -= d.size
	}
}
