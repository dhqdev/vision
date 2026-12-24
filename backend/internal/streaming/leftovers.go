package streaming

import (
	"context"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

var infoHashDir = regexp.MustCompile(`^[0-9a-f]{40}$`)

// CleanDisk deletes every film older versions left on this machine: the
// torrents (a folder per info hash in torrentDir, which the owner may have
// chosen: nothing else in it is touched), the videos on their way to Telegram
// and the HLS segments. It returns how many bytes went.
func CleanDisk(dataDir, torrentDir string) (freed int64, err error) {
	var doomed []string
	if entries, err := os.ReadDir(torrentDir); err == nil {
		for _, d := range entries {
			if d.IsDir() && infoHashDir.MatchString(d.Name()) {
				doomed = append(doomed, filepath.Join(torrentDir, d.Name()))
			}
		}
	}
	doomed = append(doomed, filepath.Join(dataDir, "telegram-tmp"))
	hls, _ := filepath.Glob(filepath.Join(os.TempDir(), "vision-hls-*"))
	for _, path := range append(doomed, hls...) {
		size := int64(0)
		_ = filepath.WalkDir(path, func(_ string, d fs.DirEntry, err error) error {
			if err == nil && d.Type().IsRegular() {
				if fi, err := d.Info(); err == nil {
					size += fi.Size()
				}
			}
			return nil
		})
		if rerr := os.RemoveAll(path); rerr != nil {
			err = rerr
			continue
		}
		freed += size
	}
	return freed, err
}

// KeepDiskClean runs CleanDisk now and every ten minutes.
func KeepDiskClean(ctx context.Context, dataDir, torrentDir string, log *slog.Logger) {
	t := time.NewTicker(10 * time.Minute)
	defer t.Stop()
	for {
		freed, err := CleanDisk(dataDir, torrentDir)
		if freed > 0 {
			log.Info("films left on disk by an older version deleted", "freedMB", freed>>20)
		}
		if err != nil {
			log.Warn("could not delete a film left on disk", "err", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}
