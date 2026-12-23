package contact

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"time"

	"reminder-backend-go/internal/config"
	"reminder-backend-go/internal/middleware"
	"reminder-backend-go/internal/utils"
)

type Relation struct {
	ID           int64     `json:"id"`
	SenderID     int64     `json:"sender_id"`
	ReceiverID   int64     `json:"receiver_id"`
	Status       string    `json:"status"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
	SenderName   *string   `json:"sender_name,omitempty"`
	SenderPhone  *string   `json:"sender_phone,omitempty"`
	SenderAvatar *string   `json:"sender_avatar,omitempty"`
}

type respondRequest struct {
	SenderID int64  `json:"senderId"`
	Action   string `json:"action"`
}

type blockRequest struct {
	TargetUserID int64 `json:"targetUserId"`
}

// RegisterRoutes mounts all /api/v1/contacts endpoints onto mux.
func RegisterRoutes(mux *http.ServeMux, pool *sql.DB, cfg *config.Config) {
	requireAuth := middleware.RequireUserAuth(cfg.JWTSecret)

	mux.Handle("GET /api/v1/contacts/requests", requireAuth(http.HandlerFunc(handleGetRequests(pool))))
	mux.Handle("POST /api/v1/contacts/respond", requireAuth(http.HandlerFunc(handleRespond(pool))))
	mux.Handle("GET /api/v1/contacts/blocked", requireAuth(http.HandlerFunc(handleGetBlocked(pool))))
	mux.Handle("POST /api/v1/contacts/block", requireAuth(http.HandlerFunc(handleBlock(pool))))
	mux.Handle("POST /api/v1/contacts/unblock", requireAuth(http.HandlerFunc(handleUnblock(pool))))
}

func handleGetRequests(pool *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		authUser, ok := middleware.UserFromContext(r.Context())
		if !ok {
			utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
			return
		}
		list, err := queryRelations(pool, authUser.UserID, "pending", "r.created_at DESC")
		if err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to fetch contact requests", nil)
			return
		}
		utils.WriteSuccess(w, http.StatusOK, list, "", nil)
	}
}

func handleGetBlocked(pool *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		authUser, ok := middleware.UserFromContext(r.Context())
		if !ok {
			utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
			return
		}
		list, err := queryRelations(pool, authUser.UserID, "blocked", "r.updated_at DESC")
		if err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to fetch blocked users", nil)
			return
		}
		utils.WriteSuccess(w, http.StatusOK, list, "", nil)
	}
}

func handleRespond(pool *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		authUser, ok := middleware.UserFromContext(r.Context())
		if !ok {
			utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
			return
		}

		var req respondRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.SenderID <= 0 {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", nil)
			return
		}

		statusMap := map[string]string{
			"accept":  "accepted",
			"decline": "declined",
			"block":   "blocked",
			"mute":    "muted",
		}
		status, valid := statusMap[req.Action]
		if !valid {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", "invalid action")
			return
		}

		tx, err := pool.BeginTx(r.Context(), nil)
		if err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to start request response", nil)
			return
		}
		defer tx.Rollback()
		if _, err := tx.ExecContext(r.Context(),
			`INSERT INTO contacts_relations (sender_id, receiver_id, status) VALUES (?, ?, ?)
			 ON DUPLICATE KEY UPDATE status = VALUES(status), updated_at = CURRENT_TIMESTAMP`,
			req.SenderID, authUser.UserID, status); err != nil {
			utils.WriteError(w, http.StatusBadRequest, "Failed to respond to request", nil)
			return
		}
		if req.Action == "decline" || req.Action == "block" {
			rows, err := tx.QueryContext(r.Context(),
				`SELECT id FROM tasks WHERE creator_id = ? AND assignee_id = ? AND status IN ('upcoming', 'pending')`,
				req.SenderID, authUser.UserID)
			if err != nil {
				utils.WriteError(w, http.StatusInternalServerError, "Failed to find related tasks", nil)
				return
			}
			var taskIDs []string
			for rows.Next() {
				var taskID string
				if err := rows.Scan(&taskID); err != nil {
					rows.Close()
					utils.WriteError(w, http.StatusInternalServerError, "Failed to read related tasks", nil)
					return
				}
				taskIDs = append(taskIDs, taskID)
			}
			if err := rows.Err(); err != nil {
				rows.Close()
				utils.WriteError(w, http.StatusInternalServerError, "Failed to read related tasks", nil)
				return
			}
			rows.Close()
			if _, err := tx.ExecContext(r.Context(),
				`UPDATE tasks SET status = 'declined', completed_at = CURRENT_TIMESTAMP
				 WHERE creator_id = ? AND assignee_id = ? AND status IN ('upcoming', 'pending')`,
				req.SenderID, authUser.UserID); err != nil {
				utils.WriteError(w, http.StatusInternalServerError, "Failed to decline related tasks", nil)
				return
			}
			for _, taskID := range taskIDs {
				if err := publishTaskChange(r.Context(), tx, req.SenderID, taskID); err != nil {
					utils.WriteError(w, http.StatusInternalServerError, "Failed to publish task decline", nil)
					return
				}
				if err := publishTaskChange(r.Context(), tx, authUser.UserID, taskID); err != nil {
					utils.WriteError(w, http.StatusInternalServerError, "Failed to publish task decline", nil)
					return
				}
			}
		}
		if req.Action == "accept" {
			if err := PublishContactChange(r.Context(), tx, req.SenderID, authUser.UserID, req.SenderID); err != nil {
				utils.WriteError(w, http.StatusInternalServerError, "Failed to publish request acceptance", nil)
				return
			}
		}
		if err := tx.Commit(); err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to save request response", nil)
			return
		}

		utils.WriteSuccess(w, http.StatusOK, nil, "Contact request "+req.Action+"ed successfully", nil)
	}
}

func handleBlock(pool *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		authUser, ok := middleware.UserFromContext(r.Context())
		if !ok {
			utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
			return
		}

		var req blockRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.TargetUserID <= 0 {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", nil)
			return
		}

		if err := setRelation(pool, req.TargetUserID, authUser.UserID, "blocked"); err != nil {
			utils.WriteError(w, http.StatusBadRequest, "Failed to block user", nil)
			return
		}
		utils.WriteSuccess(w, http.StatusOK, nil, "User blocked successfully", nil)
	}
}

func handleUnblock(pool *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		authUser, ok := middleware.UserFromContext(r.Context())
		if !ok {
			utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
			return
		}

		var req blockRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.TargetUserID <= 0 {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", nil)
			return
		}

		if err := setRelation(pool, req.TargetUserID, authUser.UserID, "accepted"); err != nil {
			utils.WriteError(w, http.StatusBadRequest, "Failed to unblock user", nil)
			return
		}
		utils.WriteSuccess(w, http.StatusOK, nil, "User unblocked successfully", nil)
	}
}

func setRelation(pool *sql.DB, senderID, receiverID int64, status string) error {
	_, err := pool.Exec(
		`INSERT INTO contacts_relations (sender_id, receiver_id, status) VALUES (?, ?, ?)
		 ON DUPLICATE KEY UPDATE status = VALUES(status), updated_at = CURRENT_TIMESTAMP`,
		senderID, receiverID, status,
	)
	return err
}

func queryRelations(pool *sql.DB, receiverID int64, status, orderBy string) ([]Relation, error) {
	rows, err := pool.Query(
		`SELECT r.id, r.sender_id, r.receiver_id, r.status, r.created_at, r.updated_at,
		        u.name AS sender_name, u.phone_number AS sender_phone, u.avatar_url AS sender_avatar
		 FROM contacts_relations r
		 JOIN users u ON r.sender_id = u.id
		 WHERE r.receiver_id = ? AND r.status = ?
		 ORDER BY `+orderBy,
		receiverID, status,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	results := make([]Relation, 0)
	for rows.Next() {
		var rel Relation
		if err := rows.Scan(
			&rel.ID, &rel.SenderID, &rel.ReceiverID, &rel.Status, &rel.CreatedAt, &rel.UpdatedAt,
			&rel.SenderName, &rel.SenderPhone, &rel.SenderAvatar,
		); err != nil {
			return nil, err
		}
		results = append(results, rel)
	}
	return results, nil
}
