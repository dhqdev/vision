//go:build unix

package streaming

import "syscall"

// allocRAM takes n bytes of memory outside the Go heap: video waiting to be
// played would otherwise make the garbage collector keep about twice as much.
// Pages nobody wrote to take no memory.
func allocRAM(n int) ([]byte, error) {
	return syscall.Mmap(-1, 0, n, syscall.PROT_READ|syscall.PROT_WRITE, syscall.MAP_ANON|syscall.MAP_PRIVATE)
}

// freeRAM gives the memory back to the system at once. b must not be used again.
func freeRAM(b []byte) { _ = syscall.Munmap(b) }
