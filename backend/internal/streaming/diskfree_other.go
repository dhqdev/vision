//go:build !linux && !darwin

package streaming

// freeBytes is not known here: the check is skipped.
func freeBytes(string) (int64, bool) { return 0, false }
