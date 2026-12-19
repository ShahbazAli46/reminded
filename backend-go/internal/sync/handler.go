package sync

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"

	"reminder-backend-go/internal/config"
	"reminder-backend-go/internal/middleware"
	"reminder-backend-go/internal/utils"
)

type SyncChange struct {
	Sequence  uint64          `json:"sequence"`
	Entity    string          `json:"entity"`
	Operation string          `json:"operation"`
	EntityID  string          `json:"id"`
	Payload   json.RawMessage `json:"payload,omitempty"`
}

type Handler struct {
	pool *sql.DB
	cfg  *config.Config
}

func RegisterRoutes(mux *http.ServeMux, pool *sql.DB, cfg *config.Config) {
	h := &Handler{pool: pool, cfg: cfg}
	auth := middleware.RequireUserAuth(cfg.JWTSecret)
	mux.Handle("GET /api/v1/sync", auth(http.HandlerFunc(h.getDeltaSync)))
}

func (h *Handler) getDeltaSync(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
		return
	}

	var since uint64
	if raw := r.URL.Query().Get("since"); raw != "" {
		if parsed, err := strconv.ParseUint(raw, 10, 64); err == nil {
			since = parsed
		}
	}

	limit := 100
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 && parsed <= 500 {
			limit = parsed
		}
	}

	var latestSeq uint64
	var initialized bool
	err := h.pool.QueryRowContext(r.Context(),
		`SELECT latest_sequence, initialized FROM user_sync_state WHERE user_id = ? LIMIT 1`,
		user.UserID,
	).Scan(&latestSeq, &initialized)
	if err == sql.ErrNoRows {
		latestSeq = 0
		initialized = false
	} else if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to read sync state", err.Error())
		return
	}

	rows, err := h.pool.QueryContext(r.Context(),
		`SELECT sequence, entity, operation, entity_id, payload
		 FROM user_sync_changes
		 WHERE user_id = ? AND sequence > ?
		 ORDER BY sequence ASC
		 LIMIT ?`,
		user.UserID, since, limit+1,
	)
	if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to read sync changes", err.Error())
		return
	}
	defer rows.Close()

	changes := make([]SyncChange, 0)
	for rows.Next() {
		var c SyncChange
		var payloadRaw []byte
		if err := rows.Scan(&c.Sequence, &c.Entity, &c.Operation, &c.EntityID, &payloadRaw); err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to scan sync change", err.Error())
			return
		}
		if len(payloadRaw) > 0 {
			c.Payload = json.RawMessage(payloadRaw)
		}
		changes = append(changes, c)
	}

	hasMore := false
	if len(changes) > limit {
		hasMore = true
		changes = changes[:limit]
	}

	nextCursor := since
	if len(changes) > 0 {
		nextCursor = changes[len(changes)-1].Sequence
	}

	utils.WriteSuccess(w, http.StatusOK, map[string]any{
		"initialized":    initialized,
		"latestSequence": latestSeq,
		"nextCursor":     nextCursor,
		"hasMore":        hasMore,
		"changes":        changes,
	}, "", nil)
}
