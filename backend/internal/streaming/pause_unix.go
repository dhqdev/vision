//go:build unix

package streaming

import (
	"os"
	"syscall"
)

// pauseProcess stops a program where it is, or lets it go on. It returns
// whether that was done.
func pauseProcess(p *os.Process, pause bool) bool {
	if p == nil {
		return false
	}
	sig := syscall.SIGCONT
	if pause {
		sig = syscall.SIGSTOP
	}
	return p.Signal(sig) == nil
}
