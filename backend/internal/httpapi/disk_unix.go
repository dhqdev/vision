//go:build unix

package httpapi

import "syscall"

// diskUsage reports the space of the file system holding dir (nil when unknown).
func diskUsage(dir string) map[string]int64 {
	var st syscall.Statfs_t
	if dir == "" || syscall.Statfs(dir, &st) != nil {
		return nil
	}
	total := int64(st.Blocks) * int64(st.Bsize)
	free := int64(st.Bavail) * int64(st.Bsize)
	return map[string]int64{"total": total, "free": free, "used": total - free}
}
