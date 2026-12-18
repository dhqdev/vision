package httpapi

import (
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// spaHandler serves the built frontend (VISION_WEB_DIR). Unknown paths fall
// back to index.html so client-side routes keep working.
func spaHandler(dir string) http.Handler {
	root := http.Dir(dir)
	files := http.FileServer(root)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := path.Clean("/" + r.URL.Path)
		if strings.HasPrefix(p, "/api/") {
			writeError(w, r, http.StatusNotFound, "not_found", "route not found")
			return
		}
		if p != "/" {
			if f, err := root.Open(p); err == nil {
				st, serr := f.Stat()
				f.Close()
				if serr == nil && !st.IsDir() {
					if strings.HasPrefix(p, "/assets/") {
						w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
					}
					files.ServeHTTP(w, r)
					return
				}
			}
		}
		index := filepath.Join(dir, "index.html")
		f, err := os.Open(index)
		if err != nil {
			writeError(w, r, http.StatusNotFound, "not_found", "frontend not found in VISION_WEB_DIR")
			return
		}
		defer f.Close()
		st, err := f.Stat()
		if err != nil {
			writeError(w, r, http.StatusInternalServerError, "internal", "cannot read index.html")
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeContent(w, r, "index.html", st.ModTime(), f)
	})
}
