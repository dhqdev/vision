package streaming

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCleanDisk(t *testing.T) {
	data, tmp := t.TempDir(), t.TempDir()
	t.Setenv("TMPDIR", tmp)
	torrents := filepath.Join(data, "torrents")
	hash := strings.Repeat("ab12", 10)
	write := func(path string) string {
		_ = os.MkdirAll(filepath.Dir(path), 0o755)
		if err := os.WriteFile(path, make([]byte, 1000), 0o600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	gone := []string{
		write(filepath.Join(torrents, hash, "Filme", "filme.mkv")),
		write(filepath.Join(data, "telegram-tmp", "7", "video.mp4")),
		write(filepath.Join(tmp, "vision-hls-abc-1", "seg_0.m4s")),
	}
	kept := []string{
		write(filepath.Join(data, "vision.db")),
		write(filepath.Join(data, "secret.key")),
		write(filepath.Join(data, "updater", "state")),
		write(filepath.Join(torrents, "minhas fotos", "foto.jpg")), // the folder may be the owner's
		write(filepath.Join(torrents, "nota.txt")),
		write(filepath.Join(tmp, "outro")),
	}
	if freed, err := CleanDisk(data, torrents); freed != 3000 || err != nil {
		t.Fatalf("freed %d, %v", freed, err)
	}
	for _, p := range gone {
		if _, err := os.Stat(p); !os.IsNotExist(err) {
			t.Errorf("%s is still there", p)
		}
	}
	for _, p := range kept {
		if _, err := os.Stat(p); err != nil {
			t.Errorf("%s was deleted", p)
		}
	}
	if freed, err := CleanDisk(data, torrents); freed != 0 || err != nil {
		t.Fatalf("again: %d, %v", freed, err)
	}
	if _, err := CleanDisk(filepath.Join(data, "none"), filepath.Join(data, "none", "x")); err != nil {
		t.Fatalf("no folders: %v", err)
	}
}
