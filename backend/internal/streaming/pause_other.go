//go:build !unix

package streaming

import "os"

// pauseProcess can't pause a program here: ffmpeg only follows -readrate.
func pauseProcess(*os.Process, bool) bool { return false }
