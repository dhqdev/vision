//go:build !linux

package ramfile

import "os"

func create(string) (*os.File, error) { return nil, ErrUnsupported }

func free(*os.File, int64, int64) {}

// Held is the memory the file takes now.
func (f *File) Held() int64 { return 0 }
