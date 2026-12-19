package httpapi

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCompressJSON(t *testing.T) {
	body := `{"rows":[` + strings.Repeat(`{"name":"Popular","items":[]},`, 200) + `{}]}`
	h := compressJSON(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/media" {
			w.Header().Set("Content-Type", "video/mp4")
			_, _ = w.Write([]byte("not json"))
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, body)
	}))
	srv := httptest.NewServer(h)
	defer srv.Close()
	get := func(path, enc string) (*http.Response, []byte) {
		req, _ := http.NewRequest(http.MethodGet, srv.URL+path, nil)
		if enc != "" {
			req.Header.Set("Accept-Encoding", enc) // set by hand: the transport does not decompress
		}
		tr := &http.Transport{DisableCompression: true}
		resp, err := (&http.Client{Transport: tr}).Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		return resp, b
	}

	resp, raw := get("/api/board", "gzip, deflate, br")
	if resp.Header.Get("Content-Encoding") != "gzip" {
		t.Fatalf("JSON not compressed: %v", resp.Header)
	}
	if len(raw) >= len(body)/4 {
		t.Fatalf("compressed %d bytes from %d", len(raw), len(body))
	}
	zr, err := gzip.NewReader(strings.NewReader(string(raw)))
	if err != nil {
		t.Fatal(err)
	}
	plain, _ := io.ReadAll(zr)
	if string(plain) != body {
		t.Fatal("decompressed body differs")
	}

	if resp, raw := get("/api/board", ""); resp.Header.Get("Content-Encoding") != "" || string(raw) != body {
		t.Fatal("client without gzip got a compressed answer")
	}
	if resp, _ := get("/api/board", "gzip;q=0"); resp.Header.Get("Content-Encoding") != "" {
		t.Fatal("gzip;q=0 must not be compressed")
	}
	if resp, raw := get("/media", "gzip"); resp.Header.Get("Content-Encoding") != "" || string(raw) != "not json" {
		t.Fatal("media must pass untouched")
	}
}

func TestTrimStreamsKeepsTheChoice(t *testing.T) {
	items := make([]StreamItem, 10)
	for i := range items {
		items[i].order = i
	}
	out, best, alts := trimStreams(items, 3, 7, []int{1, 9})
	// kept: 0,1,2 (first three), 7 (recommended), 9 (alternative)
	if len(out) != 5 {
		t.Fatalf("kept %d items", len(out))
	}
	if out[best].order != 7 {
		t.Fatalf("recommended points to %d", out[best].order)
	}
	if out[alts[0]].order != 1 || out[alts[1]].order != 9 {
		t.Fatalf("alternatives point to %d, %d", out[alts[0]].order, out[alts[1]].order)
	}
	if _, b, _ := trimStreams(items, 3, -1, nil); b != -1 {
		t.Fatal("no recommended must stay -1")
	}
}
