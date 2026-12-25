package httpapi

import (
	"bytes"
	"encoding/json"
	"image/jpeg"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os/exec"
	"path/filepath"
	"slices"
	"testing"

	"github.com/dhqdev/vision/backend/internal/streaming"
)

// The TV asks for the keyframes of a film and for the picture of a point with
// the link of the probe, which it already has.
func TestPicturesOfAFilm(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	dir := t.TempDir()
	for name, args := range map[string][]string{
		"film.mkv":  {"-f", "lavfi", "-i", "testsrc=s=640x268:r=24:d=12", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-force_key_frames", "expr:gte(t,n_forced*3)"},
		"sound.mka": {"-f", "lavfi", "-i", "sine=d=12", "-c:a", "aac"},
	} {
		if out, err := exec.Command("ffmpeg", append(append([]string{"-v", "error"}, args...), filepath.Join(dir, name))...).CombinedOutput(); err != nil {
			t.Skipf("ffmpeg: %v %s", err, out)
		}
	}
	films := httptest.NewServer(http.StripPrefix("/api/stream/", http.FileServer(http.Dir(dir))))
	defer films.Close()
	var signer *streaming.Signer
	api := newTestAPI(t, nil, true, func(d *Deps) {
		signer = d.Signer
		d.Transcoder = streaming.NewTranscoder("ffmpeg", "ffprobe", films.URL, false, 1, d.Log)
	})
	probe := func(name string) string {
		return signer.Sign("/api/stream/probe", url.Values{"src": {"/api/stream/" + name}})
	}
	var index struct {
		Keyframes []float64
		Frames    bool
	}
	_, b, _ := api.get(probe("film.mkv")+"&keyframes=1", "", http.StatusOK)
	if err := json.Unmarshal(b, &index); err != nil || !index.Frames || !slices.Equal(index.Keyframes, []float64{0, 3, 6, 9}) {
		t.Errorf("keyframes: %s (%v)", b, err)
	}
	_, seven, h := api.get(probe("film.mkv")+"&frame=7.2", "", http.StatusOK)
	if c, err := jpeg.DecodeConfig(bytes.NewReader(seven)); err != nil || c.Width != 448 || c.Height != 252 {
		t.Errorf("picture: %+v, %v", c, err)
	}
	if h.Get("Content-Type") != "image/jpeg" || h.Get("Cache-Control") != "private, max-age=86400" {
		t.Errorf("headers: %v", h)
	}
	// The points around a keyframe have its picture.
	if _, b, _ = api.get(probe("film.mkv")+"&frame=5&near=1", "", http.StatusOK); !bytes.Equal(b, seven) {
		t.Error("5 s does not have the picture of 6 s")
	}
	if _, b, _ = api.get(probe("film.mkv")+"&frame=1", "", http.StatusOK); bytes.Equal(b, seven) {
		t.Error("1 s has the picture of 6 s")
	}
	for _, bad := range []string{"", "abc", "NaN", "Inf"} {
		api.get(probe("film.mkv")+"&frame="+bad, "", http.StatusBadRequest)
	}
	api.get(probe("sound.mka")+"&frame=3", "", http.StatusNotFound)
	api.get("/api/stream/probe?src=/api/stream/film.mkv&frame=7", "", http.StatusForbidden)
}
