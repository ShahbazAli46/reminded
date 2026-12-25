package sync

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"reminder-backend-go/internal/config"
)

func TestSyncRouteFailClosed(t *testing.T) {
	mux := http.NewServeMux()
	RegisterRoutes(mux, nil, &config.Config{JWTSecret: "sync-secret"})

	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/sync?since=0", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("GET /api/v1/sync: got %d want 401", rec.Code)
	}
}
