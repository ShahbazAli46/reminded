package media

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/google/uuid"
	"reminder-backend-go/internal/config"
	"reminder-backend-go/internal/middleware"
	"reminder-backend-go/internal/utils"
)

const maxUploadBytes = 50 * 1024 * 1024

type uploadURLRequest struct {
	TaskID      string `json:"taskId"`
	ContentType string `json:"contentType"`
	Size        int64  `json:"size"`
}

func RegisterRoutes(mux *http.ServeMux, pool *sql.DB, cfg *config.Config) {
	r2 := NewR2Service(cfg.R2)
	auth := middleware.RequireUserAuth(cfg.JWTSecret)

	mux.Handle("POST /api/v1/media/upload-url", auth(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		handleCreateUploadURL(w, r, pool, r2, cfg.JWTSecret)
	})))
	mux.Handle("GET /api/v1/media/{objectId}/download-url", auth(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		handleCreateDownloadURL(w, r, pool, r2)
	})))
	mux.Handle("DELETE /api/v1/media/{objectId}", auth(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		handleDeleteMedia(w, r, pool, r2)
	})))
}

func isTaskParticipant(ctx context.Context, pool *sql.DB, taskID string, userID int64) (bool, error) {
	var id string
	err := pool.QueryRowContext(
		ctx,
		"SELECT id FROM tasks WHERE id = ? AND (creator_id = ? OR assignee_id = ?) LIMIT 1",
		taskID, userID, userID,
	).Scan(&id)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

func handleCreateUploadURL(w http.ResponseWriter, r *http.Request, pool *sql.DB, r2 *R2Service, secret string) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
		return
	}

	var req uploadURLRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		utils.WriteError(w, http.StatusBadRequest, "Validation failed", nil)
		return
	}
	if req.ContentType == "" {
		req.ContentType = "application/octet-stream"
	}
	if len(req.ContentType) > 120 || req.Size <= 0 || req.Size > maxUploadBytes {
		utils.WriteError(w, http.StatusBadRequest, "Validation failed", nil)
		return
	}
	if req.TaskID != "" {
		participant, err := isTaskParticipant(r.Context(), pool, req.TaskID, user.UserID)
		if err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Could not verify task membership", nil)
			return
		}
		if !participant {
			utils.WriteError(w, http.StatusForbidden, "Forbidden", nil)
			return
		}
	}

	upload, err := r2.CreatePresignedUpload(r.Context(), req.ContentType)
	if err != nil {
		status := http.StatusBadRequest
		if strings.Contains(err.Error(), "not configured") {
			status = http.StatusServiceUnavailable
		}
		utils.WriteError(w, status, err.Error(), nil)
		return
	}
	utils.WriteSuccess(w, http.StatusCreated, struct {
		*PresignedUpload
		Proof string `json:"uploadProof"`
	}{upload, uploadProof(secret, user.UserID, upload.ObjectID)}, "", nil)
}

func handleCreateDownloadURL(w http.ResponseWriter, r *http.Request, pool *sql.DB, r2 *R2Service) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
		return
	}

	objectID := r.PathValue("objectId")
	if _, err := uuid.Parse(objectID); err != nil {
		utils.WriteError(w, http.StatusBadRequest, "Invalid media or task identifier", nil)
		return
	}
	taskID := r.URL.Query().Get("taskId")
	if taskID == "" {
		utils.WriteError(w, http.StatusBadRequest, "Invalid media or task identifier", nil)
		return
	}

	participant, err := isTaskParticipant(r.Context(), pool, taskID, user.UserID)
	if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Could not verify task membership", nil)
		return
	}
	if !participant {
		utils.WriteError(w, http.StatusForbidden, "Forbidden", nil)
		return
	}

	ownsMedia, err := TaskMediaExists(r.Context(), pool, taskID, objectID)
	if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Could not verify media ownership", nil)
		return
	}
	if !ownsMedia {
		utils.WriteError(w, http.StatusNotFound, "Media not found for this task", nil)
		return
	}

	download, err := r2.CreatePresignedDownload(r.Context(), objectID)
	if err != nil {
		status := http.StatusBadRequest
		if strings.Contains(err.Error(), "not configured") {
			status = http.StatusServiceUnavailable
		}
		utils.WriteError(w, status, err.Error(), nil)
		return
	}
	utils.WriteSuccess(w, http.StatusOK, download, "", nil)
}

func handleDeleteMedia(w http.ResponseWriter, r *http.Request, pool *sql.DB, r2 *R2Service) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
		return
	}

	objectID := r.PathValue("objectId")
	if _, err := uuid.Parse(objectID); err != nil {
		utils.WriteError(w, http.StatusBadRequest, "Invalid media or task identifier", nil)
		return
	}
	taskID := r.URL.Query().Get("taskId")
	if taskID == "" {
		utils.WriteError(w, http.StatusBadRequest, "Invalid media or task identifier", nil)
		return
	}

	participant, err := isTaskParticipant(r.Context(), pool, taskID, user.UserID)
	if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Could not verify task membership", nil)
		return
	}
	if !participant {
		utils.WriteError(w, http.StatusForbidden, "Forbidden", nil)
		return
	}

	ownsMedia, err := TaskMediaExists(r.Context(), pool, taskID, objectID)
	if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Could not verify media ownership", nil)
		return
	}
	if !ownsMedia {
		utils.WriteError(w, http.StatusNotFound, "Media not found for this task", nil)
		return
	}

	if err := r2.Delete(r.Context(), objectID); err != nil {
		status := http.StatusBadRequest
		if strings.Contains(err.Error(), "not configured") {
			status = http.StatusServiceUnavailable
		}
		utils.WriteError(w, status, err.Error(), nil)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
