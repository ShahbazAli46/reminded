package task

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

type Task struct {
	ID                          string          `json:"id"`
	CreatorID                   int64           `json:"creator_id"`
	AssigneePhone               string          `json:"assignee_phone"`
	AssigneeID                  *int64          `json:"assignee_id"`
	Title                       *string         `json:"title"`
	Note                        *string         `json:"note"`
	AttachmentURL               *string         `json:"attachment_url"`
	AudioNoteURL                *string         `json:"audio_note_url"`
	AudioNoteDuration           *string         `json:"audio_note_duration"`
	EncryptedTaskKeyForCreator  *string         `json:"encrypted_task_key_for_creator"`
	EncryptedTaskKeyForAssignee *string         `json:"encrypted_task_key_for_assignee"`
	EncryptedPayload            *string         `json:"encrypted_payload"`
	PayloadIV                   *string         `json:"payload_iv"`
	Priority                    string          `json:"priority"`
	Status                      string          `json:"status"`
	DueAt                       time.Time       `json:"due_at"`
	RemindBefore                json.RawMessage `json:"remind_before"`
	RepeatPattern               string          `json:"repeat_pattern"`
	ReadState                   string          `json:"read_state"`
	CreatedAt                   time.Time       `json:"created_at"`
	UpdatedAt                   time.Time       `json:"updated_at"`
	CompletedAt                 *time.Time      `json:"completed_at"`
}

type Comment struct {
	ID                   string    `json:"id"`
	TaskID               string    `json:"task_id"`
	SenderID             *int64    `json:"sender_id"`
	IsSystem             bool      `json:"is_system"`
	MessageType          string    `json:"message_type"`
	EncryptedContent     string    `json:"encrypted_content"`
	ContentIV            string    `json:"content_iv"`
	VoiceDurationSeconds *int      `json:"voice_duration_seconds"`
	ReadState            string    `json:"read_state"`
	CreatedAt            time.Time `json:"created_at"`
	UpdatedAt            time.Time `json:"updated_at"`
}

func newUUID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return hex.EncodeToString(b[0:4]) + "-" + hex.EncodeToString(b[4:6]) + "-" + hex.EncodeToString(b[6:8]) + "-" + hex.EncodeToString(b[8:10]) + "-" + hex.EncodeToString(b[10:16])
}

func scanTask(row interface{ Scan(...any) error }) (*Task, error) {
	var t Task
	var remindRaw []byte
	err := row.Scan(
		&t.ID, &t.CreatorID, &t.AssigneePhone, &t.AssigneeID,
		&t.Title, &t.Note, &t.AttachmentURL, &t.AudioNoteURL, &t.AudioNoteDuration,
		&t.EncryptedTaskKeyForCreator, &t.EncryptedTaskKeyForAssignee,
		&t.EncryptedPayload, &t.PayloadIV,
		&t.Priority, &t.Status, &t.DueAt, &remindRaw, &t.RepeatPattern, &t.ReadState,
		&t.CreatedAt, &t.UpdatedAt, &t.CompletedAt,
	)
	if err != nil {
		return nil, err
	}
	if len(remindRaw) > 0 {
		t.RemindBefore = json.RawMessage(remindRaw)
	}
	return &t, nil
}

const taskColumns = `id, creator_id, assignee_phone, assignee_id,
	title, note, attachment_url, audio_note_url, audio_note_duration,
	encrypted_task_key_for_creator, encrypted_task_key_for_assignee,
	encrypted_payload, payload_iv,
	priority, status, due_at, remind_before, repeat_pattern, read_state,
	created_at, updated_at, completed_at`

func ListForUser(ctx context.Context, pool *sql.DB, userID int64) ([]Task, error) {
	rows, err := pool.QueryContext(ctx,
		`SELECT `+taskColumns+` FROM tasks WHERE creator_id = ? OR assignee_id = ? ORDER BY due_at ASC`,
		userID, userID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	tasks := make([]Task, 0)
	for rows.Next() {
		t, err := scanTask(rows)
		if err != nil {
			return nil, err
		}
		tasks = append(tasks, *t)
	}
	return tasks, rows.Err()
}

func FindByIDForUser(ctx context.Context, pool *sql.DB, taskID string, userID int64) (*Task, error) {
	row := pool.QueryRowContext(ctx,
		`SELECT `+taskColumns+` FROM tasks WHERE id = ? AND (creator_id = ? OR assignee_id = ?) LIMIT 1`,
		taskID, userID, userID,
	)
	t, err := scanTask(row)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return t, err
}

func ListComments(ctx context.Context, pool *sql.DB, taskID string) ([]Comment, error) {
	rows, err := pool.QueryContext(ctx,
		`SELECT id, task_id, sender_id, is_system, message_type, encrypted_content, content_iv, voice_duration_seconds, read_state, created_at, updated_at
		 FROM task_comments WHERE task_id = ? ORDER BY created_at ASC`,
		taskID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	comments := make([]Comment, 0)
	for rows.Next() {
		var c Comment
		if err := rows.Scan(
			&c.ID, &c.TaskID, &c.SenderID, &c.IsSystem, &c.MessageType,
			&c.EncryptedContent, &c.ContentIV, &c.VoiceDurationSeconds, &c.ReadState,
			&c.CreatedAt, &c.UpdatedAt,
		); err != nil {
			return nil, err
		}
		comments = append(comments, c)
	}
	return comments, rows.Err()
}

func commentCursor(createdAt time.Time, id string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(createdAt.UTC().Format(time.RFC3339Nano) + "|" + id))
}

func parseCommentCursor(value string) (time.Time, string, error) {
	raw, err := base64.RawURLEncoding.DecodeString(value)
	if err != nil {
		return time.Time{}, "", fmt.Errorf("invalid comment cursor")
	}
	parts := strings.SplitN(string(raw), "|", 2)
	if len(parts) != 2 {
		return time.Time{}, "", fmt.Errorf("invalid comment cursor")
	}
	at, err := time.Parse(time.RFC3339Nano, parts[0])
	if err != nil || parts[1] == "" {
		return time.Time{}, "", fmt.Errorf("invalid comment cursor")
	}
	return at, parts[1], nil
}

func ListCommentsPage(ctx context.Context, pool *sql.DB, taskID, after string, limit int) ([]Comment, string, bool, error) {
	if limit < 1 {
		limit = 30
	}
	if limit > 100 {
		limit = 100
	}
	args := []any{taskID}
	query := `SELECT id, task_id, sender_id, is_system, message_type, encrypted_content, content_iv, voice_duration_seconds, read_state, created_at, updated_at
		FROM task_comments WHERE task_id = ?`
	if after != "" {
		at, id, err := parseCommentCursor(after)
		if err != nil {
			return nil, "", false, err
		}
		query += ` AND (created_at > ? OR (created_at = ? AND id > ?))`
		args = append(args, at, at, id)
	}
	if after != "" {
		query += ` ORDER BY created_at ASC, id ASC LIMIT ?`
	} else {
		query += ` ORDER BY created_at DESC, id DESC LIMIT ?`
	}
	args = append(args, limit+1)
	rows, err := pool.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, "", false, err
	}
	defer rows.Close()
	comments := make([]Comment, 0, limit)
	for rows.Next() {
		var c Comment
		if err := rows.Scan(&c.ID, &c.TaskID, &c.SenderID, &c.IsSystem, &c.MessageType, &c.EncryptedContent, &c.ContentIV, &c.VoiceDurationSeconds, &c.ReadState, &c.CreatedAt, &c.UpdatedAt); err != nil {
			return nil, "", false, err
		}
		comments = append(comments, c)
	}
	if err := rows.Err(); err != nil {
		return nil, "", false, err
	}
	hasMore := len(comments) > limit
	if hasMore {
		comments = comments[:limit]
	}
	if after == "" {
		for left, right := 0, len(comments)-1; left < right; left, right = left+1, right-1 {
			comments[left], comments[right] = comments[right], comments[left]
		}
	}
	if len(comments) == 0 {
		return comments, after, hasMore, nil
	}
	return comments, commentCursor(comments[len(comments)-1].CreatedAt, comments[len(comments)-1].ID), hasMore, nil
}

func FindComment(ctx context.Context, pool *sql.DB, taskID, commentID string) (*Comment, error) {
	row := pool.QueryRowContext(ctx, `SELECT id, task_id, sender_id, is_system, message_type, encrypted_content, content_iv, voice_duration_seconds, read_state, created_at, updated_at
		FROM task_comments WHERE task_id = ? AND id = ? LIMIT 1`, taskID, commentID)
	var c Comment
	if err := row.Scan(&c.ID, &c.TaskID, &c.SenderID, &c.IsSystem, &c.MessageType, &c.EncryptedContent, &c.ContentIV, &c.VoiceDurationSeconds, &c.ReadState, &c.CreatedAt, &c.UpdatedAt); err == sql.ErrNoRows {
		return nil, nil
	} else if err != nil {
		return nil, err
	}
	return &c, nil
}
