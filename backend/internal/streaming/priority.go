package streaming

import (
	"context"
	"os/exec"
	"sync"
)

var (
	lowOnce   sync.Once
	lowPrefix []string
)

// lowPriority builds an ffmpeg command that runs with the lowest CPU priority
// (nice 19) and only uses the disk when nobody else needs it (ionice idle), so
// the work in the background does not slow down who is watching. Without
// those tools (Windows, a minimal system) the command runs as it is.
func lowPriority(ctx context.Context, name string, args ...string) *exec.Cmd {
	lowOnce.Do(func() {
		if p, err := exec.LookPath("ionice"); err == nil && exec.Command(p, "-c", "3", "true").Run() == nil {
			lowPrefix = append(lowPrefix, p, "-c", "3")
		}
		if p, err := exec.LookPath("nice"); err == nil && exec.Command(p, "-n", "19", "true").Run() == nil {
			lowPrefix = append(lowPrefix, p, "-n", "19")
		}
	})
	if len(lowPrefix) == 0 {
		return exec.CommandContext(ctx, name, args...)
	}
	full := append(append(append([]string{}, lowPrefix[1:]...), name), args...)
	return exec.CommandContext(ctx, lowPrefix[0], full...)
}
