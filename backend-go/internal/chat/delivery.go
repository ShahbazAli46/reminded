package chat

import (
	"context"
	"database/sql"
	"log"
	"net/http"
	"strconv"
	"time"

	"reminder-backend-go/internal/config"
	"reminder-backend-go/internal/fcm"
	"reminder-backend-go/internal/middleware"
	"reminder-backend-go/internal/utils"
)

type Service struct {
	Pool *sql.DB
	Push *fcm.Service
	Hub  *Hub
}

func NewService(pool *sql.DB, push *fcm.Service) *Service { return &Service{pool, push, NewHub()} }

// Committed is called only after the comment insertion has succeeded.
func (s *Service) Committed(taskID, commentID string, senderID int64) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var creator int64
		var assignee sql.NullInt64
		if err := s.Pool.QueryRowContext(ctx, "SELECT creator_id, assignee_id FROM tasks WHERE id = ?", taskID).Scan(&creator, &assignee); err != nil {
			log.Printf("[Chat] notification task lookup failed: %v", err)
			return
		}
		receiver := otherParticipant(creator, assignee, senderID)
		if receiver == 0 {
			return
		}
		var suppressed int
		err := s.Pool.QueryRowContext(ctx, `SELECT COUNT(*) FROM contacts_relations WHERE
   ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)) AND status IN ('blocked','muted')`, senderID, receiver, receiver, senderID).Scan(&suppressed)
		if err != nil || suppressed > 0 {
			return
		}
		if s.Hub != nil {
			s.Hub.BroadcastUser(taskID, receiver, map[string]any{
				"type": "chat:notify", "taskId": taskID, "commentId": commentID,
				"recipientId": strconv.FormatInt(receiver, 10),
			})
		}
		if s.Push != nil {
			s.push(ctx, receiver, taskID, commentID, false)
		}
	}()
}

func otherParticipant(creator int64, assignee sql.NullInt64, sender int64) int64 {
	if !assignee.Valid || assignee.Int64 == creator {
		return 0
	}
	if sender == creator {
		return assignee.Int64
	}
	if sender == assignee.Int64 {
		return creator
	}
	return 0
}

func (s *Service) push(ctx context.Context, receiver int64, taskID, commentID string, receipt bool) {
	data := map[string]string{"type": "new_comment", "taskId": taskID, "commentId": commentID, "recipientId": strconv.FormatInt(receiver, 10), "eventId": "comment:" + commentID, "backgroundSync": "1"}
	if receipt {
		data["type"] = "comment_delivered"
		data["eventId"] = "delivered:" + commentID
	} else {
		data["displayTitle"] = "New message"
		data["displayBody"] = "You have a new reply to a shared reminder."
	}
	if err := s.Push.SendToUser(ctx, receiver, fcm.PushNotificationPayload{Data: data, DataOnly: true}); err != nil {
		log.Printf("[Chat] push dispatch failed: %v", err)
	}
}

func (s *Service) RegisterDeliveryRoute(mux *http.ServeMux, cfg *config.Config) {
	auth := middleware.RequireUserAuth(cfg.JWTSecret)
	for _, prefix := range []string{"/api/v1/tasks", "/api/v1/reminders"} {
		mux.Handle("POST "+prefix+"/{id}/comments/{commentId}/delivery-ack", auth(http.HandlerFunc(s.ack)))
	}
}
func (s *Service) ack(w http.ResponseWriter, r *http.Request) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		utils.WriteError(w, 401, "Unauthorized", nil)
		return
	}
	taskID, commentID := r.PathValue("id"), r.PathValue("commentId")
	var sender, creator int64
	var assignee sql.NullInt64
	var state string
	err := s.Pool.QueryRowContext(r.Context(), `SELECT c.sender_id,t.creator_id,t.assignee_id,c.read_state FROM task_comments c JOIN tasks t ON t.id=c.task_id WHERE c.id=? AND c.task_id=? AND c.is_system=0`, commentID, taskID).Scan(&sender, &creator, &assignee, &state)
	if err != nil || otherParticipant(creator, assignee, sender) != user.UserID {
		utils.WriteError(w, 404, "Comment not found", nil)
		return
	}
	result, err := s.Pool.ExecContext(r.Context(), "UPDATE task_comments SET read_state='delivered' WHERE id=? AND task_id=? AND read_state='sent'", commentID, taskID)
	if err != nil {
		utils.WriteError(w, 500, "Could not acknowledge comment", nil)
		return
	}
	changed, _ := result.RowsAffected()
	if changed > 0 {
		s.Hub.BroadcastUser(taskID, sender, map[string]any{"type": "chat:delivered", "taskId": taskID, "commentId": commentID})
		if s.Push != nil {
			go func() {
				ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
				defer cancel()
				s.push(ctx, sender, taskID, commentID, true)
			}()
		}
		state = "delivered"
	}
	utils.WriteSuccess(w, 200, map[string]any{"commentId": commentID, "readState": state}, "", nil)
}
