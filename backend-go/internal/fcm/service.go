package fcm

import (
	"bytes"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"reminder-backend-go/internal/config"
)

type PushNotificationPayload struct {
	DataOnly bool              `json:"-"`
	Title    string            `json:"title"`
	Body     string            `json:"body"`
	Data     map[string]string `json:"data,omitempty"`
}

type NewTaskPushParams struct {
	ReceiverID        int64
	TaskID            string
	Title             string
	Note              string
	SenderName        string
	SenderPhone       string
	SenderInitials    string
	AssigneeName      string
	AssigneePhone     string
	Priority          string
	DueAt             time.Time
	DueDateText       string
	RemindBefore      []string
	RepeatPattern     string
	AttachmentName    string
	AudioNoteDuration string
}

type Service struct {
	pool           *sql.DB
	cfg            *config.Config
	mu             sync.Mutex
	cachedToken    string
	tokenExpiresAt int64
	httpClient     *http.Client
}

func NewService(pool *sql.DB, cfg *config.Config) *Service {
	return &Service{
		pool:       pool,
		cfg:        cfg,
		httpClient: &http.Client{Timeout: 10 * time.Second},
	}
}

func (s *Service) getGoogleAccessToken(ctx context.Context) (string, error) {
	fb := s.cfg.Firebase
	if fb.ProjectID == "" || fb.ClientEmail == "" || fb.PrivateKey == "" {
		return "", nil
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	now := time.Now().Unix()
	if s.cachedToken != "" && now < s.tokenExpiresAt-60 {
		return s.cachedToken, nil
	}

	block, _ := pem.Decode([]byte(strings.ReplaceAll(fb.PrivateKey, `\n`, "\n")))
	if block == nil {
		return "", fmt.Errorf("fcm: failed to decode PEM private key")
	}

	parsedKey, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		rsaKey, rsaErr := x509.ParsePKCS1PrivateKey(block.Bytes)
		if rsaErr != nil {
			return "", fmt.Errorf("fcm: failed to parse private key: %w", err)
		}
		parsedKey = rsaKey
	}

	rsaPriv, ok := parsedKey.(*rsa.PrivateKey)
	if !ok {
		return "", fmt.Errorf("fcm: private key is not RSA")
	}

	header := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"RS256","typ":"JWT"}`))
	claimsBytes, _ := json.Marshal(map[string]any{
		"iss":   fb.ClientEmail,
		"scope": "https://www.googleapis.com/auth/firebase.messaging",
		"aud":   "https://oauth2.googleapis.com/token",
		"exp":   now + 3600,
		"iat":   now,
	})
	claims := base64.RawURLEncoding.EncodeToString(claimsBytes)
	unsigned := header + "." + claims

	hash := sha256.Sum256([]byte(unsigned))
	sig, err := rsa.SignPKCS1v15(rand.Reader, rsaPriv, crypto.SHA256, hash[:])
	if err != nil {
		return "", fmt.Errorf("fcm: failed to sign JWT: %w", err)
	}
	assertion := unsigned + "." + base64.RawURLEncoding.EncodeToString(sig)

	form := url.Values{}
	form.Set("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer")
	form.Set("assertion", assertion)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://oauth2.googleapis.com/token", strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(resp.Body)
		return "", fmt.Errorf("fcm: oauth2 token request failed (%d): %s", resp.StatusCode, string(body))
	}

	var tokenResp struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   int64  `json:"expires_in"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&tokenResp); err != nil {
		return "", err
	}
	if tokenResp.ExpiresIn == 0 {
		tokenResp.ExpiresIn = 3600
	}

	s.cachedToken = tokenResp.AccessToken
	s.tokenExpiresAt = now + tokenResp.ExpiresIn
	return s.cachedToken, nil
}

func (s *Service) sendToToken(ctx context.Context, token string, payload PushNotificationPayload, userID int64) error {
	accessToken, err := s.getGoogleAccessToken(ctx)
	if err != nil {
		return fmt.Errorf("fcm OAuth2: %w", err)
	}
	if accessToken == "" {
		return fmt.Errorf("fcm credentials are not configured")
	}

	msg := map[string]any{
		"message": map[string]any{
			"token": token,
			"notification": map[string]string{
				"title": payload.Title,
				"body":  payload.Body,
			},
			"data": payload.Data,
			"android": map[string]any{
				"priority": "high",
			},
		},
	}

	if payload.DataOnly {
		message := msg["message"].(map[string]any)
		delete(message, "notification")
		if payload.Data["action"] == "rescheduled" {
			message["apns"] = map[string]any{
				"payload": map[string]any{"aps": map[string]any{
					"alert": map[string]string{"title": payload.Title, "body": payload.Body},
					"sound": "default", "content-available": 1,
				}},
			}
		}
		// Expo SDK 50 Android reads custom application data from the JSON body.
		data := make(map[string]string, len(payload.Data)+1)
		for k, v := range payload.Data {
			data[k] = v
		}
		wrapped, _ := json.Marshal(payload.Data)
		data["body"] = string(wrapped)
		message["data"] = data
	}
	bodyBytes, _ := json.Marshal(msg)
	endpoint := fmt.Sprintf("https://fcm.googleapis.com/v1/projects/%s/messages:send", s.cfg.Firebase.ProjectID)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(bodyBytes))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("fcm send: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		respBody, _ := io.ReadAll(resp.Body)
		bodyStr := string(respBody)
		log.Printf("[FCM] rejected user=%d type=%s event=%s status=%d", userID, payload.Data["type"], payload.Data["eventId"], resp.StatusCode)
		if s.pool != nil && strings.Contains(bodyStr, "UNREGISTERED") {
			_, _ = s.pool.ExecContext(ctx, `DELETE FROM user_devices WHERE user_id = ? AND fcm_token = ?`, userID, token)
		}
		return fmt.Errorf("fcm rejected status %d", resp.StatusCode)
	}
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		log.Printf("[FCM] accepted user=%d type=%s event=%s", userID, payload.Data["type"], payload.Data["eventId"])
	}
	return nil
}

func (s *Service) SendToUser(ctx context.Context, userID int64, payload PushNotificationPayload) error {
	if s.pool == nil {
		return nil
	}
	rows, err := s.pool.QueryContext(ctx, `SELECT fcm_token FROM user_devices WHERE user_id = ?`, userID)
	if err != nil {
		return err
	}
	defer rows.Close()

	var tokens []string
	for rows.Next() {
		var t string
		if err := rows.Scan(&t); err == nil && t != "" {
			tokens = append(tokens, t)
		}
	}

	for _, t := range tokens {
		if err := s.sendToToken(ctx, t, payload, userID); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) NotifyNewTask(ctx context.Context, params NewTaskPushParams) {
	data := map[string]string{
		"type":   "new_task",
		"taskId": params.TaskID,
	}
	_ = s.SendToUser(ctx, params.ReceiverID, PushNotificationPayload{
		Title: fmt.Sprintf("New reminder from %s", params.SenderName),
		Body:  params.Title,
		Data:  data,
	})
}

func (s *Service) NotifyNewComment(ctx context.Context, receiverID int64, taskID, senderName, body string) {
	_ = s.SendToUser(ctx, receiverID, PushNotificationPayload{
		Title: fmt.Sprintf("New message from %s", senderName),
		Body:  body,
		Data: map[string]string{
			"type":   "new_comment",
			"taskId": taskID,
		},
	})
}

func (s *Service) NotifyTaskUpdate(ctx context.Context, receiverID int64, taskID, title, status string) {
	_ = s.SendToUser(ctx, receiverID, PushNotificationPayload{
		Title: "Reminder updated",
		Body:  fmt.Sprintf("%s (%s)", title, status),
		Data: map[string]string{
			"type":   "task_update",
			"taskId": taskID,
			"status": status,
		},
	})
}

func (s *Service) NotifyTaskTickUpdate(ctx context.Context, receiverID int64, taskID, readState string) {
	_ = s.SendToUser(ctx, receiverID, PushNotificationPayload{
		Title: "Read receipt",
		Body:  readState,
		Data: map[string]string{
			"type":      "task_tick",
			"taskId":    taskID,
			"readState": readState,
		},
	})
}

func (s *Service) NotifyTaskDeleted(ctx context.Context, receiverID int64, taskID string) {
	_ = s.SendToUser(ctx, receiverID, PushNotificationPayload{
		DataOnly: true,
		Data: map[string]string{
			"type":           "task_deleted",
			"taskId":         taskID,
			"backgroundSync": "1",
			"eventId":        "delete:" + taskID,
			"recipientId":    strconv.FormatInt(receiverID, 10),
		},
	})
}

// NotifyTaskRescheduled prompts the other participant to fetch the new shared schedule.
func (s *Service) NotifyTaskRescheduled(ctx context.Context, receiverID int64, taskID string, actorID int64, previous, due time.Time) {
	_ = s.SendToUser(ctx, receiverID, PushNotificationPayload{
		Title:    "Reminder rescheduled",
		DataOnly: true,
		Body:     "The date or time of your shared reminder changed.",
		Data: map[string]string{
			"type": "task_update", "action": "rescheduled", "taskId": taskID,
			"backgroundSync": "1", "displayTitle": "Reminder rescheduled",
			"eventId":     "reschedule:" + taskID + ":" + strconv.FormatInt(time.Now().UnixNano(), 10),
			"recipientId": strconv.FormatInt(receiverID, 10),
			"displayBody": "The date or time of your shared reminder changed.",
			"actorId":     fmt.Sprint(actorID), "previousDueAt": previous.UTC().Format(time.RFC3339Nano),
			"dueAt": due.UTC().Format(time.RFC3339Nano),
		},
	})
}
