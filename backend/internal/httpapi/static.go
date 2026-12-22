package httpapi

import (
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// appTypes are the TV apps under /apps/, which not every system knows.
var appTypes = map[string]string{
	".apk": "application/vnd.android.package-archive",
	".ipk": "application/vnd.debian.binary-package",
}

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
					if t := appTypes[path.Ext(p)]; t != "" {
						w.Header().Set("Content-Type", t)
						w.Header().Set("Cache-Control", "no-cache")
					}
					if strings.HasPrefix(p, "/assets/") {
						w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
					}
					files.ServeHTTP(w, r)
					return
				}
			}
		}
		if strings.HasPrefix(p, "/apps/") {
			// A missing app must not come back as the page: the installer would save HTML.
			writeError(w, r, http.StatusNotFound, "not_found", "app not found")
			return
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
