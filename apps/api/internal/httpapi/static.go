package httpapi

import (
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// handleSPA serves the built web client for every non-API route, falling back to
// index.html so client-side navigation works. Unknown /api routes stay JSON 404.
func (a *API) handleSPA(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/api/") {
		writeError(w, http.StatusNotFound, "not_found", "Unknown API route.")
		return
	}
	if a.WebDir == "" {
		writeError(w, http.StatusNotFound, "not_found", "The web client is not bundled.")
		return
	}

	// Clean the request path so ".." segments can never escape WebDir.
	cleaned := path.Clean("/" + r.URL.Path)
	full := filepath.Join(a.WebDir, filepath.FromSlash(cleaned))
	if info, err := os.Stat(full); err == nil && !info.IsDir() {
		http.ServeFile(w, r, full)
		return
	}

	index := filepath.Join(a.WebDir, "index.html")
	if _, err := os.Stat(index); err != nil {
		writeError(w, http.StatusNotFound, "not_found", "The web client is not bundled.")
		return
	}
	http.ServeFile(w, r, index)
}
