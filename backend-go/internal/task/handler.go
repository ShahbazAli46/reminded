package task

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-sql-driver/mysql"
	"reminder-backend-go/internal/chat"
	"reminder-backend-go/internal/config"
	"reminder-backend-go/internal/contact"
	"reminder-backend-go/internal/fcm"
	"reminder-backend-go/internal/media"
	"reminder-backend-go/internal/middleware"
	"reminder-backend-go/internal/utils"
)

type Handler struct {
	pool    *sql.DB
	cfg     *config.Config
	fcmSvc  *fcm.Service
	chatSvc *chat.Service
}

func RegisterRoutes(mux *http.ServeMux, pool *sql.DB, cfg *config.Config, fcmSvc *fcm.Service, chats ...*chat.Service) {
	h := &Handler{pool: pool, cfg: cfg, fcmSvc: fcmSvc}
	if len(chats) > 0 {
		h.chatSvc = chats[0]
	}
	auth := middleware.RequireUserAuth(cfg.JWTSecret)

	for _, prefix := range []string{"/api/v1/tasks", "/api/v1/reminders"} {
		mux.Handle("GET "+prefix, auth(http.HandlerFunc(h.getTasks)))
		mux.Handle("POST "+prefix, auth(http.HandlerFunc(h.createTask)))
		mux.Handle("GET "+prefix+"/{id}", auth(http.HandlerFunc(h.getTaskDetails)))
		mux.Handle("GET "+prefix+"/{id}/comments", auth(http.HandlerFunc(h.getCommentsPage)))
		mux.Handle("GET "+prefix+"/{id}/comments/{commentId}", auth(http.HandlerFunc(h.getComment)))
		mux.Handle("PUT "+prefix+"/{id}", auth(http.HandlerFunc(h.updateFields)))
		mux.Handle("DELETE "+prefix+"/{id}", auth(http.HandlerFunc(h.deleteTask)))
		mux.Handle("PATCH "+prefix+"/{id}/status", auth(http.HandlerFunc(h.updateStatus)))
		mux.Handle("PATCH "+prefix+"/{id}/read", auth(http.HandlerFunc(h.markRead)))
		mux.Handle("POST "+prefix+"/{id}/delivery-ack", auth(http.HandlerFunc(h.ackDelivered)))
		mux.Handle("POST "+prefix+"/{id}/notified-ack", auth(http.HandlerFunc(h.ackNotified)))
		mux.Handle("POST "+prefix+"/{id}/comments", auth(http.HandlerFunc(h.postComment)))
	}
}

func (h *Handler) getCommentsPage(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
		return
	}
	taskID := r.PathValue("id")
	if t, err := FindByIDForUser(r.Context(), h.pool, taskID, user.UserID); err != nil || t == nil {
		utils.WriteError(w, http.StatusNotFound, "Task not found", nil)
		return
	}
	limit := 30
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			limit = parsed
		}
	}
	comments, cursor, hasMore, err := ListCommentsPage(r.Context(), h.pool, taskID, r.URL.Query().Get("after"), limit)
	if err != nil {
		utils.WriteError(w, http.StatusBadRequest, "Invalid comments cursor", err.Error())
		return
	}
	utils.WriteSuccess(w, http.StatusOK, map[string]any{"comments": comments, "cursor": cursor, "hasMore": hasMore}, "", nil)
}

func (h *Handler) getComment(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
		return
	}
	taskID := r.PathValue("id")
	if t, err := FindByIDForUser(r.Context(), h.pool, taskID, user.UserID); err != nil || t == nil {
		utils.WriteError(w, http.StatusNotFound, "Task not found", nil)
		return
	}
	comment, err := FindComment(r.Context(), h.pool, taskID, r.PathValue("commentId"))
	if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to fetch comment", nil)
		return
	}
	if comment == nil {
		utils.WriteError(w, http.StatusNotFound, "Comment not found", nil)
		return
	}
	utils.WriteSuccess(w, http.StatusOK, map[string]any{"comment": comment}, "", nil)
}

func (h *Handler) getTasks(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
		return
	}
	tasks, err := ListForUser(r.Context(), h.pool, user.UserID)
	if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to fetch tasks", err.Error())
		return
	}
	utils.WriteSuccess(w, http.StatusOK, map[string]any{"tasks": tasks}, "", nil)
}

func (h *Handler) createTask(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
		return
	}

	var body struct {
		ID                          string            `json:"id"`
		AssigneePhone               string            `json:"assigneePhone"`
		MediaObjectIDs              []string          `json:"mediaObjectIds"`
		MediaUploadProofs           map[string]string `json:"mediaUploadProofs"`
		EncryptedTaskKeyForCreator  string            `json:"encryptedTaskKeyForCreator"`
		EncryptedTaskKeyForAssignee *string           `json:"encryptedTaskKeyForAssignee"`
		EncryptedPayload            string            `json:"encryptedPayload"`
		PayloadIV                   string            `json:"payloadIv"`
		Priority                    string            `json:"priority"`
		DueAt                       string            `json:"dueAt"`
		RemindBefore                json.RawMessage   `json:"remindBefore"`
		RepeatPattern               string            `json:"repeatPattern"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		utils.WriteError(w, http.StatusBadRequest, "Invalid request body", err.Error())
		return
	}
	if body.AssigneePhone == "" || body.EncryptedTaskKeyForCreator == "" || body.EncryptedPayload == "" || body.PayloadIV == "" || body.DueAt == "" {
		utils.WriteError(w, http.StatusBadRequest, "Missing required encrypted task fields", nil)
		return
	}

	// Older clients did not receive upload proofs. Preserve task creation for
	// their queued requests, without granting access to unverified objects.
	if body.MediaUploadProofs == nil {
		body.MediaObjectIDs = nil
	}
	if !media.ValidUploads(h.cfg.JWTSecret, user.UserID, body.MediaObjectIDs, body.MediaUploadProofs) {
		utils.WriteError(w, http.StatusBadRequest, "Invalid media upload references", nil)
		return
	}

	taskID := body.ID
	if taskID == "" {
		taskID = newUUID()
	}
	priority := body.Priority
	if priority == "" {
		priority = "medium"
	}
	repeatPattern := body.RepeatPattern
	if repeatPattern == "" {
		repeatPattern = "none"
	}
	dueAt, err := time.Parse(time.RFC3339, body.DueAt)
	if err != nil {
		utils.WriteError(w, http.StatusBadRequest, "Invalid dueAt timestamp", err.Error())
		return
	}

	normalizedPhone := utils.NormalizePhoneNumber(body.AssigneePhone)
	phoneHash := utils.HashPhoneNumber(normalizedPhone)
	var assigneeID sql.NullInt64
	_ = h.pool.QueryRowContext(r.Context(), `SELECT id FROM users WHERE phone_hash = ? LIMIT 1`, phoneHash).Scan(&assigneeID)

	var remindArg any
	if len(body.RemindBefore) > 0 {
		remindArg = string(body.RemindBefore)
	}

	tx, err := h.pool.BeginTx(r.Context(), nil)
	if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to start task creation", nil)
		return
	}
	defer tx.Rollback()
	_, err = tx.ExecContext(r.Context(),
		`INSERT INTO tasks (
			id, creator_id, assignee_phone, assignee_id,
			encrypted_task_key_for_creator, encrypted_task_key_for_assignee,
			encrypted_payload, payload_iv, priority, status, due_at, remind_before, repeat_pattern, read_state
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'upcoming', ?, ?, ?, 'sent')`,
		taskID, user.UserID, normalizedPhone, assigneeID,
		body.EncryptedTaskKeyForCreator, body.EncryptedTaskKeyForAssignee,
		body.EncryptedPayload, body.PayloadIV, priority, dueAt, remindArg, repeatPattern,
	)
	if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to create task", err.Error())
		return
	}

	if err := media.RegisterTaskMedia(r.Context(), tx, taskID, body.MediaObjectIDs); err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to link task media", nil)
		return
	}
	if assigneeID.Valid && assigneeID.Int64 != user.UserID {
		if _, err := tx.ExecContext(r.Context(),
			`INSERT INTO contacts_relations (sender_id, receiver_id, status) VALUES (?, ?, 'pending')
			 ON DUPLICATE KEY UPDATE status = CASE WHEN status IN ('accepted', 'blocked') THEN status ELSE 'pending' END,
			 updated_at = CURRENT_TIMESTAMP`, user.UserID, assigneeID.Int64); err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to create contact request", nil)
			return
		}
		if err := contact.PublishContactChange(r.Context(), tx, user.UserID, assigneeID.Int64, assigneeID.Int64); err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to publish contact request", nil)
			return
		}
	}
	if err := tx.Commit(); err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to commit task", nil)
		return
	}

	if assigneeID.Valid && assigneeID.Int64 != user.UserID && h.fcmSvc != nil {
		go h.fcmSvc.NotifyNewTask(r.Context(), fcm.NewTaskPushParams{
			ReceiverID: assigneeID.Int64,
			TaskID:     taskID,
			Title:      "New encrypted reminder",
			SenderName: user.PhoneNumber,
			DueAt:      dueAt,
		})
	}

	created, _ := FindByIDForUser(r.Context(), h.pool, taskID, user.UserID)
	utils.WriteSuccess(w, http.StatusCreated, map[string]any{"task": created}, "Task created", nil)
}

func (h *Handler) getTaskDetails(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
		return
	}
	taskID := r.PathValue("id")
	t, err := FindByIDForUser(r.Context(), h.pool, taskID, user.UserID)
	if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to fetch task", err.Error())
		return
	}
	if t == nil {
		utils.WriteError(w, http.StatusNotFound, "Task not found", nil)
		return
	}
	comments := []Comment{}
	if r.URL.Query().Get("comments") != "none" {
		var err error
		comments, err = ListComments(r.Context(), h.pool, taskID)
		if err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to fetch comments", err.Error())
			return
		}
	}
	utils.WriteSuccess(w, http.StatusOK, map[string]any{"task": t, "comments": comments}, "", nil)
}

func (h *Handler) updateFields(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
		return
	}
	taskID := r.PathValue("id")
	t, err := FindByIDForUser(r.Context(), h.pool, taskID, user.UserID)
	if err != nil || t == nil {
		utils.WriteError(w, http.StatusNotFound, "Task not found", nil)
		return
	}

	var body struct {
		EncryptedPayload            *string `json:"encryptedPayload"`
		PayloadIV                   *string `json:"payloadIv"`
		EncryptedTaskKeyForAssignee *string `json:"encryptedTaskKeyForAssignee"`
		Priority                    *string `json:"priority"`
		DueAt                       *string `json:"dueAt"`
		RepeatPattern               *string `json:"repeatPattern"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		utils.WriteError(w, http.StatusBadRequest, "Invalid request body", err.Error())
		return
	}

	// Shared participants may change the schedule. Content edits remain with the creator.
	contentEdit := body.EncryptedPayload != nil || body.PayloadIV != nil || body.EncryptedTaskKeyForAssignee != nil || body.Priority != nil || body.RepeatPattern != nil
	if contentEdit && t.CreatorID != user.UserID {
		utils.WriteError(w, http.StatusForbidden, "Only the creator can edit reminder content", nil)
		return
	}
	var dueAt time.Time
	rescheduled := false
	if body.DueAt != nil {
		dueAt, err = time.Parse(time.RFC3339, *body.DueAt)
		if err != nil || !dueAt.After(time.Now()) {
			utils.WriteError(w, http.StatusBadRequest, "Choose a future date and time", nil)
			return
		}
		if !canReschedule(t.Status) {
			utils.WriteError(w, http.StatusConflict, "Only active accepted reminders can be rescheduled", nil)
			return
		}
		rescheduled = !dueAt.Equal(t.DueAt)
	}

	sets := make([]string, 0)
	args := make([]any, 0)
	if body.EncryptedPayload != nil {
		sets = append(sets, "encrypted_payload = ?")
		args = append(args, *body.EncryptedPayload)
	}
	if body.PayloadIV != nil {
		sets = append(sets, "payload_iv = ?")
		args = append(args, *body.PayloadIV)
	}
	if body.EncryptedTaskKeyForAssignee != nil {
		sets = append(sets, "encrypted_task_key_for_assignee = ?")
		args = append(args, *body.EncryptedTaskKeyForAssignee)
	}
	if body.Priority != nil {
		sets = append(sets, "priority = ?")
		args = append(args, *body.Priority)
	}
	if body.DueAt != nil {
		if rescheduled {
			sets = append(sets, "due_at = ?")
			args = append(args, dueAt)
		}
	}
	if body.RepeatPattern != nil {
		sets = append(sets, "repeat_pattern = ?")
		args = append(args, *body.RepeatPattern)
	}

	if len(sets) > 0 {
		tx, txErr := h.pool.BeginTx(r.Context(), nil)
		if txErr != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to update task", nil)
			return
		}
		defer tx.Rollback()
		// Lock and compare the version used to build this change so concurrent edits are retried.
		var currentDue time.Time
		var currentStatus string
		err = tx.QueryRowContext(r.Context(), "SELECT due_at, status FROM tasks WHERE id = ? FOR UPDATE", taskID).Scan(&currentDue, &currentStatus)
		if err != nil || !currentDue.Equal(t.DueAt) || currentStatus != t.Status {
			utils.WriteError(w, http.StatusConflict, "Reminder changed. Refresh and try again", nil)
			return
		}
		if rescheduled && (t.AssigneeID == nil || *t.AssigneeID != t.CreatorID) {
			var accepted int
			err = tx.QueryRowContext(r.Context(), `SELECT 1 FROM contacts_relations
				WHERE sender_id = ? AND receiver_id = ? AND status = 'accepted' FOR UPDATE`, t.CreatorID, t.AssigneeID).Scan(&accepted)
			if err != nil || accepted == 0 {
				utils.WriteError(w, http.StatusForbidden, "Accept the reminder connection before rescheduling", nil)
				return
			}
		}
		args = append(args, taskID)
		_, err = tx.ExecContext(r.Context(), "UPDATE tasks SET "+strings.Join(sets, ", ")+", updated_at = CURRENT_TIMESTAMP WHERE id = ?", args...)
		if err == nil {
			for _, recipient := range taskParticipants(t) {
				err = publishTaskEdit(r.Context(), tx, recipient, taskID, user.UserID, t.DueAt, rescheduled)
				if err != nil {
					break
				}
			}
		}
		if err == nil {
			err = tx.Commit()
		}
		if err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to update task", nil)
			return
		}
		if rescheduled && h.fcmSvc != nil {
			for _, recipient := range taskParticipants(t) {
				if recipient != user.UserID {
					go h.fcmSvc.NotifyTaskRescheduled(context.Background(), recipient, taskID, user.UserID, t.DueAt, dueAt)
				}
			}
		}
	}

	updated, _ := FindByIDForUser(r.Context(), h.pool, taskID, user.UserID)
	utils.WriteSuccess(w, http.StatusOK, map[string]any{"task": updated}, "Task updated", nil)
}

func publishTaskDeleteSync(ctx context.Context, tx *sql.Tx, userID int64, taskID string) error {
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO user_sync_state (user_id) VALUES (?) ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)`,
		userID,
	); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE user_sync_state SET latest_sequence = latest_sequence + 1 WHERE user_id = ?`,
		userID,
	); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `
		INSERT INTO user_sync_changes (user_id, sequence, entity, operation, entity_id, payload)
		SELECT user_id, latest_sequence, 'task', 'delete', ?, NULL
		FROM user_sync_state WHERE user_id = ?`,
		taskID, userID,
	)
	return err
}

func (h *Handler) deleteTask(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
		return
	}
	taskID := r.PathValue("id")

	tx, err := h.pool.BeginTx(r.Context(), nil)
	if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to delete task", err.Error())
		return
	}
	defer tx.Rollback()

	var creatorID int64
	var assigneeID sql.NullInt64
	err = tx.QueryRowContext(r.Context(),
		`SELECT creator_id, assignee_id FROM tasks WHERE id = ? AND creator_id = ? LIMIT 1`,
		taskID, user.UserID,
	).Scan(&creatorID, &assigneeID)
	if err == sql.ErrNoRows {
		utils.WriteError(w, http.StatusNotFound, "Task not found or not owned by user", nil)
		return
	}
	if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to delete task", err.Error())
		return
	}

	if err := publishTaskDeleteSync(r.Context(), tx, creatorID, taskID); err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to record task deletion", err.Error())
		return
	}
	if assigneeID.Valid && assigneeID.Int64 != creatorID {
		if err := publishTaskDeleteSync(r.Context(), tx, assigneeID.Int64, taskID); err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to record task deletion", err.Error())
			return
		}
	}

	if _, err := tx.ExecContext(r.Context(), `DELETE FROM tasks WHERE id = ? AND creator_id = ?`, taskID, user.UserID); err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to delete task", err.Error())
		return
	}
	if err := tx.Commit(); err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to delete task", err.Error())
		return
	}

	if h.chatSvc != nil {
		h.chatSvc.Hub.Broadcast(taskID, map[string]any{
			"type":   "task:deleted",
			"taskId": taskID,
		}, nil)
		h.chatSvc.Hub.CloseRoom(taskID)
	}
	if h.fcmSvc != nil && assigneeID.Valid && assigneeID.Int64 != creatorID {
		targetID := assigneeID.Int64
		go h.fcmSvc.NotifyTaskDeleted(context.Background(), targetID, taskID)
	}

	utils.WriteSuccess(w, http.StatusOK, map[string]any{"id": taskID}, "Task deleted", nil)
}

func (h *Handler) updateStatus(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
		return
	}
	taskID := r.PathValue("id")
	t, err := FindByIDForUser(r.Context(), h.pool, taskID, user.UserID)
	if err != nil || t == nil {
		utils.WriteError(w, http.StatusNotFound, "Task not found", nil)
		return
	}

	var body struct {
		Status                  string `json:"status"`
		SystemMessageCiphertext string `json:"systemMessageCiphertext"`
		SystemMessageIV         string `json:"systemMessageIv"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Status == "" {
		utils.WriteError(w, http.StatusBadRequest, "status is required", nil)
		return
	}

	if body.Status == "completed" {
		_, err = h.pool.ExecContext(r.Context(), `UPDATE tasks SET status = ?, completed_at = NOW() WHERE id = ?`, body.Status, taskID)
	} else {
		_, err = h.pool.ExecContext(r.Context(), `UPDATE tasks SET status = ?, completed_at = NULL WHERE id = ?`, body.Status, taskID)
	}
	if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to update status", err.Error())
		return
	}

	if body.SystemMessageCiphertext != "" && body.SystemMessageIV != "" {
		_, _ = h.pool.ExecContext(r.Context(),
			`INSERT INTO task_comments (id, task_id, sender_id, is_system, message_type, encrypted_content, content_iv, read_state)
			 VALUES (?, ?, ?, 1, 'system', ?, ?, 'sent')`,
			newUUID(), taskID, user.UserID, body.SystemMessageCiphertext, body.SystemMessageIV,
		)
	}

	updated, _ := FindByIDForUser(r.Context(), h.pool, taskID, user.UserID)
	utils.WriteSuccess(w, http.StatusOK, map[string]any{"task": updated}, "Status updated", nil)
}

func (h *Handler) markRead(w http.ResponseWriter, r *http.Request) {
	h.updateReadState(w, r, "opened")
}

func (h *Handler) ackDelivered(w http.ResponseWriter, r *http.Request) {
	h.updateReadState(w, r, "delivered")
}

func (h *Handler) ackNotified(w http.ResponseWriter, r *http.Request) {
	h.updateReadState(w, r, "notified")
}

func (h *Handler) updateReadState(w http.ResponseWriter, r *http.Request, state string) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
		return
	}
	taskID := r.PathValue("id")
	res, err := h.pool.ExecContext(r.Context(),
		`UPDATE tasks SET read_state = ? WHERE id = ? AND (creator_id = ? OR assignee_id = ?)`,
		state, taskID, user.UserID, user.UserID,
	)
	if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to update read state", err.Error())
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		utils.WriteError(w, http.StatusNotFound, "Task not found", nil)
		return
	}
	utils.WriteSuccess(w, http.StatusOK, map[string]any{"readState": state}, "Read state updated", nil)
}

func (h *Handler) postComment(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
		return
	}
	taskID := r.PathValue("id")
	t, err := FindByIDForUser(r.Context(), h.pool, taskID, user.UserID)
	if err != nil || t == nil {
		utils.WriteError(w, http.StatusNotFound, "Task not found", nil)
		return
	}

	var body struct {
		ID                   string `json:"id"`
		MessageType          string `json:"messageType"`
		EncryptedContent     string `json:"encryptedContent"`
		ContentIV            string `json:"contentIv"`
		VoiceDurationSeconds *int   `json:"voiceDurationSeconds"`
		MediaObjectID        string `json:"mediaObjectId"`
		MediaUploadProof     string `json:"mediaUploadProof"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		utils.WriteError(w, http.StatusBadRequest, "Invalid request body", err.Error())
		return
	}
	if body.EncryptedContent == "" || body.ContentIV == "" {
		utils.WriteError(w, http.StatusBadRequest, "encryptedContent and contentIv are required", nil)
		return
	}
	msgType := body.MessageType
	if msgType == "" {
		msgType = "text"
	}
	commentID := body.ID
	if commentID == "" {
		commentID = newUUID()
	}
	if body.MediaObjectID != "" {
		allowedType := msgType == "voice" || msgType == "image" || msgType == "text"
		if !allowedType || !media.ValidUploads(h.cfg.JWTSecret, user.UserID, []string{body.MediaObjectID}, map[string]string{body.MediaObjectID: body.MediaUploadProof}) {
			utils.WriteError(w, http.StatusBadRequest, "Invalid media reference", nil)
			return
		}
	}

	tx, err := h.pool.BeginTx(r.Context(), nil)
	if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to save comment", nil)
		return
	}
	defer tx.Rollback()
	createdAt := time.Now().UTC().Truncate(time.Second)
	_, err = tx.ExecContext(r.Context(),
		`INSERT INTO task_comments (id, task_id, sender_id, is_system, message_type, encrypted_content, content_iv, voice_duration_seconds, read_state, created_at)
		 VALUES (?, ?, ?, 0, ?, ?, ?, ?, 'sent', ?)`,
		commentID, taskID, user.UserID, msgType, body.EncryptedContent, body.ContentIV, body.VoiceDurationSeconds, createdAt,
	)
	if err != nil {
		var mysqlErr *mysql.MySQLError
		if errors.As(err, &mysqlErr) && mysqlErr.Number == 1062 {
			// Idempotent retry: return the existing comment only if task and sender match.
			var existingCreatedAt time.Time
			qErr := h.pool.QueryRowContext(r.Context(),
				`SELECT created_at FROM task_comments WHERE id = ? AND task_id = ? AND sender_id = ? LIMIT 1`,
				commentID, taskID, user.UserID,
			).Scan(&existingCreatedAt)
			if qErr != nil {
				utils.WriteError(w, http.StatusConflict, "Message ID already exists", nil)
				return
			}
			utils.WriteSuccess(w, http.StatusOK, map[string]any{
				"id":        commentID,
				"taskId":    taskID,
				"createdAt": existingCreatedAt.UTC().Format(time.RFC3339Nano),
			}, "Comment already saved", nil)
			return
		}
		utils.WriteError(w, http.StatusInternalServerError, "Failed to post comment", err.Error())
		return
	}
	if body.MediaObjectID != "" {
		if err := media.RegisterTaskMedia(r.Context(), tx, taskID, []string{body.MediaObjectID}); err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to attach media", nil)
			return
		}
	}
	if err := tx.Commit(); err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Failed to save comment", nil)
		return
	}

	createdAtStr := createdAt.Format(time.RFC3339Nano)

	if h.chatSvc != nil {
		h.chatSvc.Hub.Broadcast(taskID, map[string]any{"type": "chat:message", "data": map[string]any{
			"id": commentID, "task_id": taskID, "sender_id": user.UserID, "message_type": msgType,
			"encrypted_content": body.EncryptedContent, "content_iv": body.ContentIV,
			"voice_duration_seconds": body.VoiceDurationSeconds, "read_state": "sent", "created_at": createdAtStr,
		}}, nil)
		h.chatSvc.Committed(taskID, commentID, user.UserID)
	}
	utils.WriteSuccess(w, http.StatusCreated, map[string]any{"id": commentID, "taskId": taskID, "createdAt": createdAtStr}, "Comment posted", nil)
}
