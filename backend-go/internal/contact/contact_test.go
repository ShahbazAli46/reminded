package contact

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"reminder-backend-go/internal/config"
)

func TestContactRoutesFailClosed(t *testing.T) {
	mux := http.NewServeMux()
	RegisterRoutes(mux, nil, &config.Config{JWTSecret: "contact-secret"})

	for _, tc := range []struct{ method, path string }{
		{http.MethodGet, "/api/v1/contacts/requests"},
		{http.MethodPost, "/api/v1/contacts/respond"},
		{http.MethodGet, "/api/v1/contacts/blocked"},
		{http.MethodPost, "/api/v1/contacts/block"},
		{http.MethodPost, "/api/v1/contacts/unblock"},
	} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(tc.method, tc.path, nil))
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("%s %s: got %d want 401", tc.method, tc.path, rec.Code)
		}
	}
}
