package task

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"reminder-backend-go/internal/config"
)

func TestTaskRoutesFailClosed(t *testing.T) {
	mux := http.NewServeMux()
	RegisterRoutes(mux, nil, &config.Config{JWTSecret: "task-secret"}, nil)

	for _, prefix := range []string{"/api/v1/tasks", "/api/v1/reminders"} {
		for _, tc := range []struct{ method, path string }{
			{http.MethodGet, prefix},
			{http.MethodPost, prefix},
			{http.MethodGet, prefix + "/t1"},
			{http.MethodGet, prefix + "/t1/comments"},
			{http.MethodGet, prefix + "/t1/comments/c1"},
			{http.MethodPut, prefix + "/t1"},
			{http.MethodDelete, prefix + "/t1"},
			{http.MethodPatch, prefix + "/t1/status"},
			{http.MethodPatch, prefix + "/t1/read"},
			{http.MethodPost, prefix + "/t1/delivery-ack"},
			{http.MethodPost, prefix + "/t1/notified-ack"},
			{http.MethodPost, prefix + "/t1/comments"},
		} {
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, httptest.NewRequest(tc.method, tc.path, nil))
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("%s %s: got %d want 401", tc.method, tc.path, rec.Code)
			}
		}
	}
}
