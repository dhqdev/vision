package streaming

import (
	"encoding/binary"
	"errors"
	"fmt"
	"io"
)

const osHashChunk = 64 * 1024

// OpenSubtitlesHash computes the OpenSubtitles "moviehash": file size plus the
// sum of the 64-bit little-endian words of the first and last 64 KiB.
// Subtitle add-ons receive it as the videoHash extra.
func OpenSubtitlesHash(r io.ReadSeeker, size int64) (string, error) {
	if size < osHashChunk {
		return "", errors.New("file too small for an OpenSubtitles hash")
	}
	hash := uint64(size)
	buf := make([]byte, osHashChunk)
	read := func(offset int64) error {
		if _, err := r.Seek(offset, io.SeekStart); err != nil {
			return err
		}
		if _, err := io.ReadFull(r, buf); err != nil {
			return err
		}
		for i := 0; i < osHashChunk; i += 8 {
			hash += binary.LittleEndian.Uint64(buf[i : i+8])
		}
		return nil
	}
	if err := read(0); err != nil {
		return "", err
	}
	if err := read(size - osHashChunk); err != nil {
		return "", err
	}
	return fmt.Sprintf("%016x", hash), nil
}
