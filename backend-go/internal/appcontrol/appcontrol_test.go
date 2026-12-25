package appcontrol

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"reminder-backend-go/internal/config"
)

func TestCompareSemver(t *testing.T) {
	cases := []struct {
		a, b string
		want int
	}{
		{"1.0.0", "1.0.0", 0},
		{"1.0.0", "1.0.1", -1},
		{"2.0.0", "1.9.9", 1},
		{"v1.2.0-beta.1", "1.2.0", 0},
	}
	for _, tc := range cases {
		if got := compareSemver(tc.a, tc.b); got != tc.want {
			t.Errorf("compareSemver(%q, %q) = %d, want %d", tc.a, tc.b, got, tc.want)
		}
	}
}

func TestAppControlStatusAndAdminAuth(t *testing.T) {
	cache := &appControlCache{
		row: &AppControlRow{
			ID:                   1,
			MaintenanceMode:      1,
			MaintenanceBypassKey: "bypass-ok",
			MinVersionAndroid:    "2.0.0",
			LatestVersionAndroid: "2.5.0",
			FeaturesJSON:         json.RawMessage(`{"voice_notes":true}`),
		},
		expiresAt: time.Now().Add(time.Minute),
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/app-control", handleCheckStatus(nil, cache))

	// Invalid platform -> 400
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/app-control?platform=windows", nil))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid platform: got %d want 400", rec.Code)
	}

	// Below min version + maintenance active
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/app-control?platform=android&version=1.5.0", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("got %d want 200", rec.Code)
	}
	var body struct {
		Data struct {
			Maintenance struct{ Active bool }
			Update      struct {
				Type     string
				Required bool
			}
		}
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if !body.Data.Maintenance.Active || body.Data.Update.Type != "force_update" || !body.Data.Update.Required {
		t.Fatalf("unexpected response: %+v", body)
	}

	// Bypass key disables maintenance; version between min and latest -> soft_update
	req := httptest.NewRequest(http.MethodGet, "/api/v1/app-control?platform=android&version=2.1.0", nil)
	req.Header.Set("x-maintenance-bypass", "bypass-ok")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Data.Maintenance.Active || body.Data.Update.Type != "soft_update" {
		t.Fatalf("unexpected bypass/soft_update response: %+v", body)
	}

	// Admin endpoints fail closed
	adminMux := http.NewServeMux()
	RegisterRoutes(adminMux, nil, &config.Config{AdminAPIKey: "adm-secret"})
	rec = httptest.NewRecorder()
	adminMux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/app-control/admin", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("admin missing key: got %d want 401", rec.Code)
	}
}
