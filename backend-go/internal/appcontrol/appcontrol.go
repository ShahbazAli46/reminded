package appcontrol

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"reminder-backend-go/internal/config"
	"reminder-backend-go/internal/middleware"
	"reminder-backend-go/internal/utils"
)

type AppControlRow struct {
	ID                   int64           `json:"id"`
	MaintenanceMode      int             `json:"maintenance_mode"`
	MaintenanceTitle     string          `json:"maintenance_title"`
	MaintenanceMessage   string          `json:"maintenance_message"`
	MaintenanceBypassKey string          `json:"maintenance_bypass_key"`
	MinVersionAndroid    string          `json:"min_version_android"`
	LatestVersionAndroid string          `json:"latest_version_android"`
	StoreURLAndroid      string          `json:"store_url_android"`
	MinVersionIOS        string          `json:"min_version_ios"`
	LatestVersionIOS     string          `json:"latest_version_ios"`
	StoreURLIOS          string          `json:"store_url_ios"`
	MinVersionWeb        string          `json:"min_version_web"`
	LatestVersionWeb     string          `json:"latest_version_web"`
	ForceUpdateTitle     string          `json:"force_update_title"`
	ForceUpdateMessage   string          `json:"force_update_message"`
	SoftUpdateTitle      string          `json:"soft_update_title"`
	SoftUpdateMessage    string          `json:"soft_update_message"`
	AnnouncementEnabled  int             `json:"announcement_enabled"`
	AnnouncementType     string          `json:"announcement_type"`
	AnnouncementTitle    string          `json:"announcement_title"`
	AnnouncementMessage  string          `json:"announcement_message"`
	FeaturesJSON         json.RawMessage `json:"features_json"`
	UpdatedAt            time.Time       `json:"updated_at"`
}

const appControlCacheTTL = 5 * time.Minute

type appControlCache struct {
	mu        sync.RWMutex
	row       *AppControlRow
	expiresAt time.Time
}

func (c *appControlCache) get(pool *sql.DB) (*AppControlRow, error) {
	c.mu.RLock()
	if c.row != nil && time.Now().Before(c.expiresAt) {
		row := c.row
		c.mu.RUnlock()
		return row, nil
	}
	c.mu.RUnlock()

	row, err := getAppControlRow(pool)
	if err != nil {
		return nil, err
	}

	c.mu.Lock()
	c.row = row
	c.expiresAt = time.Now().Add(appControlCacheTTL)
	c.mu.Unlock()
	return row, nil
}

func (c *appControlCache) invalidate() {
	c.mu.Lock()
	c.row = nil
	c.expiresAt = time.Time{}
	c.mu.Unlock()
}

// RegisterRoutes mounts all /api/v1/app-control endpoints onto mux.
func RegisterRoutes(mux *http.ServeMux, pool *sql.DB, cfg *config.Config) {
	requireAdmin := middleware.RequireAdminAuth(cfg.AdminAPIKey)
	cache := &appControlCache{}

	mux.HandleFunc("GET /api/v1/app-control", handleCheckStatus(pool, cache))
	mux.Handle("GET /api/v1/app-control/admin", requireAdmin(http.HandlerFunc(handleGetAdminConfig(pool))))
	mux.Handle("POST /api/v1/app-control/admin", requireAdmin(http.HandlerFunc(handleUpdateAdminConfig(pool, cache))))
}

func handleCheckStatus(pool *sql.DB, cache *appControlCache) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		platform := strings.ToLower(r.URL.Query().Get("platform"))
		if platform == "" {
			platform = "android"
		}
		if platform != "ios" && platform != "android" && platform != "web" {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", "invalid platform")
			return
		}

		version := r.URL.Query().Get("version")
		if version == "" {
			version = "1.0.0"
		}
		bypassKey := r.Header.Get("x-maintenance-bypass")
		if bypassKey == "" {
			bypassKey = r.URL.Query().Get("bypass_key")
		}

		row, err := cache.get(pool)
		if err != nil {
			row = defaultAppControlRow()
		}

		isMaintenance := row.MaintenanceMode != 0 && !(bypassKey != "" && bypassKey == row.MaintenanceBypassKey)

		minVer := row.MinVersionAndroid
		latestVer := row.LatestVersionAndroid
		storeURL := row.StoreURLAndroid
		if platform == "ios" {
			minVer = row.MinVersionIOS
			latestVer = row.LatestVersionIOS
			storeURL = row.StoreURLIOS
		} else if platform == "web" {
			minVer = row.MinVersionWeb
			latestVer = row.LatestVersionWeb
			storeURL = ""
		}

		updateType := "none"
		isForce := false
		isSoft := false
		if compareSemver(version, minVer) < 0 {
			updateType = "force_update"
			isForce = true
		} else if compareSemver(version, latestVer) < 0 {
			updateType = "soft_update"
			isSoft = true
		}

		features := map[string]bool{
			"voice_notes":  true,
			"attachments":  true,
			"registration": true,
			"sharing":      true,
		}
		if len(row.FeaturesJSON) > 0 {
			_ = json.Unmarshal(row.FeaturesJSON, &features)
		}

		updateTitle := row.SoftUpdateTitle
		updateMessage := row.SoftUpdateMessage
		if isForce {
			updateTitle = row.ForceUpdateTitle
			updateMessage = row.ForceUpdateMessage
		}

		resp := map[string]any{
			"maintenance": map[string]any{
				"active":  isMaintenance,
				"title":   row.MaintenanceTitle,
				"message": row.MaintenanceMessage,
			},
			"update": map[string]any{
				"type":                  updateType,
				"required":              isForce,
				"available":             isForce || isSoft,
				"current_version":       version,
				"latest_version":        latestVer,
				"min_supported_version": minVer,
				"title":                 updateTitle,
				"message":               updateMessage,
				"store_url":             storeURL,
			},
			"announcement": map[string]any{
				"enabled": row.AnnouncementEnabled != 0,
				"type":    row.AnnouncementType,
				"title":   row.AnnouncementTitle,
				"message": row.AnnouncementMessage,
			},
			"features":  features,
			"timestamp": time.Now().UTC().Format(time.RFC3339),
		}

		utils.WriteSuccess(w, http.StatusOK, resp, "", nil)
	}
}

func handleGetAdminConfig(pool *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		row, err := getAppControlRow(pool)
		if err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				utils.WriteSuccess(w, http.StatusOK, defaultAppControlRow(), "", nil)
				return
			}
			utils.WriteError(w, http.StatusInternalServerError, "Failed to load app configuration", nil)
			return
		}
		utils.WriteSuccess(w, http.StatusOK, row, "", nil)
	}
}

func handleUpdateAdminConfig(pool *sql.DB, cache *appControlCache) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", nil)
			return
		}

		allowed := map[string]bool{
			"maintenance_mode": true, "maintenance_title": true, "maintenance_message": true, "maintenance_bypass_key": true,
			"min_version_android": true, "latest_version_android": true, "store_url_android": true,
			"min_version_ios": true, "latest_version_ios": true, "store_url_ios": true,
			"min_version_web": true, "latest_version_web": true,
			"force_update_title": true, "force_update_message": true, "soft_update_title": true, "soft_update_message": true,
			"announcement_enabled": true, "announcement_type": true, "announcement_title": true, "announcement_message": true,
			"features_json": true,
		}

		clauses := make([]string, 0)
		args := make([]any, 0)
		for k, v := range body {
			if !allowed[k] {
				continue
			}
			clauses = append(clauses, "`"+k+"` = ?")
			if k == "features_json" {
				raw, _ := json.Marshal(v)
				args = append(args, string(raw))
			} else {
				args = append(args, v)
			}
		}

		if len(clauses) > 0 {
			query := "UPDATE app_controls SET " + strings.Join(clauses, ", ") + " WHERE id = 1"
			if _, err := pool.Exec(query, args...); err != nil {
				utils.WriteError(w, http.StatusInternalServerError, "Failed to update configuration", nil)
				return
			}
			cache.invalidate()
		}

		row, err := cache.get(pool)
		if err != nil {
			row = defaultAppControlRow()
		}
		utils.WriteSuccess(w, http.StatusOK, row, "App configuration updated successfully.", nil)
	}
}

func getAppControlRow(pool *sql.DB) (*AppControlRow, error) {
	var row AppControlRow
	err := pool.QueryRow(
		`SELECT id, maintenance_mode, maintenance_title, maintenance_message, maintenance_bypass_key,
		        min_version_android, latest_version_android, store_url_android,
		        min_version_ios, latest_version_ios, store_url_ios,
		        min_version_web, latest_version_web,
		        force_update_title, force_update_message, soft_update_title, soft_update_message,
		        announcement_enabled, announcement_type, announcement_title, announcement_message,
		        features_json, updated_at
		 FROM app_controls WHERE id = 1 LIMIT 1`,
	).Scan(
		&row.ID, &row.MaintenanceMode, &row.MaintenanceTitle, &row.MaintenanceMessage, &row.MaintenanceBypassKey,
		&row.MinVersionAndroid, &row.LatestVersionAndroid, &row.StoreURLAndroid,
		&row.MinVersionIOS, &row.LatestVersionIOS, &row.StoreURLIOS,
		&row.MinVersionWeb, &row.LatestVersionWeb,
		&row.ForceUpdateTitle, &row.ForceUpdateMessage, &row.SoftUpdateTitle, &row.SoftUpdateMessage,
		&row.AnnouncementEnabled, &row.AnnouncementType, &row.AnnouncementTitle, &row.AnnouncementMessage,
		&row.FeaturesJSON, &row.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	return &row, nil
}

func defaultAppControlRow() *AppControlRow {
	return &AppControlRow{
		ID:                   1,
		MaintenanceTitle:     "System Under Maintenance",
		MaintenanceMessage:   "We are performing server updates. Please check back shortly.",
		MaintenanceBypassKey: "bypass_admin_2026",
		MinVersionAndroid:    "1.0.0",
		LatestVersionAndroid: "1.0.0",
		StoreURLAndroid:      "https://play.google.com/store/apps/details?id=com.reminder.app",
		MinVersionIOS:        "1.0.0",
		LatestVersionIOS:     "1.0.0",
		StoreURLIOS:          "https://apps.apple.com/app/id123456789",
		MinVersionWeb:        "1.0.0",
		LatestVersionWeb:     "1.0.0",
		ForceUpdateTitle:     "Update Required",
		ForceUpdateMessage:   "A required update is available. Please update to continue.",
		SoftUpdateTitle:      "New Version Available",
		SoftUpdateMessage:    "A new update is available with improvements and fixes.",
		AnnouncementType:     "info",
		FeaturesJSON:         json.RawMessage(`{"voice_notes":true,"attachments":true,"registration":true}`),
		UpdatedAt:            time.Now(),
	}
}

func compareSemver(a, b string) int {
	pa := parseSemverParts(a)
	pb := parseSemverParts(b)
	for i := 0; i < 3; i++ {
		if pa[i] < pb[i] {
			return -1
		}
		if pa[i] > pb[i] {
			return 1
		}
	}
	return 0
}

func parseSemverParts(v string) [3]int {
	v = strings.TrimPrefix(strings.TrimSpace(v), "v")
	if idx := strings.IndexAny(v, "-+"); idx != -1 {
		v = v[:idx]
	}
	parts := strings.Split(v, ".")
	var out [3]int
	for i := 0; i < 3 && i < len(parts); i++ {
		if n, err := strconv.Atoi(parts[i]); err == nil {
			out[i] = n
		}
	}
	return out
}
