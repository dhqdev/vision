package ramfile

import (
	"os"

	"golang.org/x/sys/unix"
)

func create(name string) (*os.File, error) {
	fd, err := unix.MemfdCreate(name, unix.MFD_CLOEXEC)
	if err != nil {
		return nil, os.NewSyscallError("memfd_create", err)
	}
	return os.NewFile(uintptr(fd), name), nil
}

// free gives back the memory of a stretch (it reads as zeros from then on),
// to the end of its last page.
func free(f *os.File, off, n int64) {
	n = (n + 4095) &^ 4095
	_ = unix.Fallocate(int(f.Fd()), unix.FALLOC_FL_PUNCH_HOLE|unix.FALLOC_FL_KEEP_SIZE, off, n)
}

// Held is the memory the file takes now.
func (f *File) Held() int64 {
	var st unix.Stat_t
	if unix.Fstat(int(f.f.Fd()), &st) != nil {
		return 0
	}
	return st.Blocks * 512
}
