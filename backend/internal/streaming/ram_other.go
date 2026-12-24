//go:build !unix

package streaming

func allocRAM(n int) ([]byte, error) { return make([]byte, n), nil }

func freeRAM([]byte) {}
