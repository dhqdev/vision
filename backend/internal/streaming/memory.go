package streaming

import (
	"bufio"
	"os"
	"strconv"
	"strings"
)

// Everything a film needs on its way to the player is kept in memory. How
// much each part may take follows the machine: a small server (a Raspberry Pi)
// keeps less and downloads again more often.

// DefaultTorrentMemory is a sixteenth of the memory of the machine (or of what
// the container may use), from 128 MB to 512 MB: the most the pieces take with
// several torrents being watched at once (one takes much less, see pieceMemory).
func DefaultTorrentMemory() int64 { return ramShare(16, 128<<20, 512<<20) }

// ramShare is 1/part of the memory available to the process, within lo and hi
// (and lo when it can't tell).
func ramShare(part, lo, hi int64) int64 {
	return min(max(totalRAM()/part, lo), hi)
}

// totalRAM reads the memory of the machine, or the limit of the container
// when it is lower (0: unknown).
func totalRAM() int64 {
	var total int64
	if f, err := os.Open("/proc/meminfo"); err == nil {
		defer f.Close()
		for sc := bufio.NewScanner(f); sc.Scan(); {
			if v, ok := strings.CutPrefix(sc.Text(), "MemTotal:"); ok {
				kb, _ := strconv.ParseInt(strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(v), "kB")), 10, 64)
				total = kb << 10
				break
			}
		}
	}
	for _, p := range []string{"/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"} {
		if b, err := os.ReadFile(p); err == nil {
			if n, err := strconv.ParseInt(strings.TrimSpace(string(b)), 10, 64); err == nil && n > 0 && (total == 0 || n < total) {
				total = n
			}
		}
	}
	return total
}
