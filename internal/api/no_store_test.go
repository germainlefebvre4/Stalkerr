package api

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestAPIV1ResponsesAreNoStore(t *testing.T) {
	setupTestDB(t)
	server := NewServer()

	req, _ := http.NewRequest("GET", "/api/v1/filters", nil)
	w := httptest.NewRecorder()
	server.router.ServeHTTP(w, req)

	if got := w.Header().Get("Cache-Control"); got != "no-store" {
		t.Fatalf("expected Cache-Control no-store, got %q (status %d)", got, w.Code)
	}
}
