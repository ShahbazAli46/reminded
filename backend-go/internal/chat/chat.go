package chat

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/go-sql-driver/mysql"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"
	"reminder-backend-go/internal/config"
	"reminder-backend-go/internal/middleware"
	"reminder-backend-go/internal/utils"
)

var (
	ivHexRegex = regexp.MustCompile(`^[a-fA-F0-9]{24}$`)
	upgrader   = websocket.Upgrader{
		ReadBufferSize:  1024,
		WriteBufferSize: 1024,
		CheckOrigin:     func(r *http.Request) bool { return true },
	}
)

type incomingMessage struct {
	Type     string `json:"type"`
	TaskID   string `json:"taskId,omitempty"`
	IsTyping *bool  `json:"isTyping,omitempty"`
	Payload  *struct {
		ID                   string `json:"id,omitempty"`
		MessageType          string `json:"messageType,omitempty"`
		EncryptedContent     string `json:"encryptedContent"`
		ContentIV            string `json:"contentIv"`
		VoiceDurationSeconds *int   `json:"voiceDurationSeconds,omitempty"`
	} `json:"payload,omitempty"`
}

func RegisterRoutes(mux *http.ServeMux, pool *sql.DB, cfg *config.Config, services ...*Service) {
	hub := NewHub()
	var service *Service
	if len(services) > 0 {
		service = services[0]
		hub = service.Hub
		service.RegisterDeliveryRoute(mux, cfg)
	}
	mux.Handle("GET /ws/chat/{taskId}", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		handleChatWS(w, r, pool, cfg, hub, service)
	}))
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

func handleChatWS(w http.ResponseWriter, r *http.Request, pool *sql.DB, cfg *config.Config, hub *Hub, service *Service) {
	// Authenticate and authorize before upgrading so unauthenticated requests never allocate a socket.
	authHeader := r.Header.Get("Authorization")
	if !strings.HasPrefix(authHeader, "Bearer ") {
		utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
		return
	}
	token := strings.TrimSpace(strings.TrimPrefix(authHeader, "Bearer "))
	user, err := middleware.AuthenticateBearerToken(token, cfg.JWTSecret)
	if err != nil {
		utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
		return
	}

	taskID := r.PathValue("taskId")
	participant, err := isTaskParticipant(r.Context(), pool, taskID, user.UserID)
	if err != nil {
		utils.WriteError(w, http.StatusInternalServerError, "Could not verify chat access", nil)
		return
	}
	if !participant {
		utils.WriteError(w, http.StatusForbidden, "Not a participant in this chat", nil)
		return
	}

	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}

	conn.SetReadLimit(maxIncomingMessageBytes)
	_ = conn.SetReadDeadline(time.Now().Add(pongWait))
	conn.SetPongHandler(func(string) error {
		return conn.SetReadDeadline(time.Now().Add(pongWait))
	})

	client := NewClient(conn, user.UserID)
	client.StartWritePump()
	hub.Join(taskID, client)
	defer func() {
		hub.Leave(taskID, client)
		hub.Broadcast(taskID, map[string]any{"type": "typing:stop", "userId": user.UserID}, client)
		client.Close()
	}()

	_ = client.SendJSON(map[string]any{"type": "chat:ready", "taskId": taskID})

	for {
		_, raw, err := conn.ReadMessage()
		if err != nil {
			break
		}
		_ = conn.SetReadDeadline(time.Now().Add(pongWait))

		var msg incomingMessage
		if err := json.Unmarshal(raw, &msg); err != nil {
			_ = client.SendJSON(map[string]any{"type": "chat:error", "error": "Invalid chat message"})
			continue
		}

		switch msg.Type {
		case "typing:start":
			if !client.AllowTyping(2 * time.Second) {
				continue
			}
			hub.Broadcast(taskID, map[string]any{"type": msg.Type, "userId": user.UserID}, client)
		case "typing:stop":
			client.ResetTypingThrottle()
			hub.Broadcast(taskID, map[string]any{"type": msg.Type, "userId": user.UserID}, client)
		case "typing":
			isTyping := msg.IsTyping != nil && *msg.IsTyping
			if isTyping {
				if !client.AllowTyping(2 * time.Second) {
					continue
				}
			} else {
				client.ResetTypingThrottle()
			}
			hub.Broadcast(taskID, map[string]any{
				"type":     "typing",
				"taskId":   taskID,
				"userId":   user.UserID,
				"isTyping": isTyping,
			}, client)
		case "chat:send":
			if msg.Payload == nil || msg.Payload.EncryptedContent == "" || !ivHexRegex.MatchString(msg.Payload.ContentIV) {
				_ = client.SendJSON(map[string]any{"type": "chat:error", "error": "Invalid chat message"})
				continue
			}
			msgID := msg.Payload.ID
			if msgID == "" {
				msgID = uuid.NewString()
			}
			msgType := msg.Payload.MessageType
			if msgType == "" {
				msgType = "text"
			}
			createdAt := time.Now().UTC().Truncate(time.Second)
			dbCtx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
			_, err := pool.ExecContext(
				dbCtx,
				`INSERT INTO task_comments (id, task_id, sender_id, message_type, encrypted_content, content_iv, voice_duration_seconds, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				msgID, taskID, user.UserID, msgType, msg.Payload.EncryptedContent, msg.Payload.ContentIV, msg.Payload.VoiceDurationSeconds, createdAt,
			)
			if err != nil {
				var mysqlErr *mysql.MySQLError
				if errors.As(err, &mysqlErr) && mysqlErr.Number == 1062 {
					// Idempotent retry: echo the already-saved message only if task and sender match.
					var existingCreatedAt time.Time
					qErr := pool.QueryRowContext(dbCtx,
						`SELECT created_at FROM task_comments WHERE id = ? AND task_id = ? AND sender_id = ? LIMIT 1`,
						msgID, taskID, user.UserID,
					).Scan(&existingCreatedAt)
					cancel()
					if qErr != nil {
						_ = client.SendJSON(map[string]any{"type": "chat:error", "error": "Message ID conflict"})
						continue
					}
					_ = client.SendJSON(map[string]any{"type": "chat:message", "data": map[string]any{
						"id":                     msgID,
						"task_id":                taskID,
						"sender_id":              user.UserID,
						"message_type":           msgType,
						"encrypted_content":      msg.Payload.EncryptedContent,
						"content_iv":             msg.Payload.ContentIV,
						"voice_duration_seconds": msg.Payload.VoiceDurationSeconds,
						"created_at":             existingCreatedAt.UTC().Format(time.RFC3339Nano),
					}})
					continue
				}
				cancel()
				_ = client.SendJSON(map[string]any{"type": "chat:error", "error": "Could not process chat message"})
				continue
			}
			cancel()
			comment := map[string]any{
				"id":                     msgID,
				"task_id":                taskID,
				"sender_id":              user.UserID,
				"message_type":           msgType,
				"encrypted_content":      msg.Payload.EncryptedContent,
				"content_iv":             msg.Payload.ContentIV,
				"voice_duration_seconds": msg.Payload.VoiceDurationSeconds,
				"created_at":             createdAt.Format(time.RFC3339Nano),
			}
			hub.Broadcast(taskID, map[string]any{"type": "chat:message", "data": comment}, nil)
			if service != nil {
				service.Committed(taskID, msgID, user.UserID)
			}
		default:
			_ = client.SendJSON(map[string]any{"type": "chat:error", "error": "Invalid chat message"})
		}
	}
}
