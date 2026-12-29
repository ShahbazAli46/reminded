package task

import (
	"context"
	"database/sql"
	"time"
)

// publishTaskEdit records the joined snapshot and schedule metadata in the edit transaction.
func publishTaskEdit(ctx context.Context, tx *sql.Tx, userID int64, taskID string, actorID int64, previous time.Time, rescheduled bool) error {
	var actor any
	var previousDue any
	if rescheduled {
		actor = actorID
		previousDue = previous.UTC().Format(time.RFC3339Nano)
	}
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO user_sync_state (user_id) VALUES (?) ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)`, userID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE user_sync_state SET latest_sequence = latest_sequence + 1 WHERE user_id = ?`, userID); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `
		INSERT INTO user_sync_changes (user_id, sequence, entity, operation, entity_id, payload)
		SELECT s.user_id, s.latest_sequence, 'task', 'upsert', t.id,
			JSON_OBJECT(
				'rescheduled_by', ?, 'previous_due_at', ?,
				'id', t.id, 'creator_id', t.creator_id, 'assignee_phone', t.assignee_phone,
				'assignee_id', t.assignee_id, 'title', t.title, 'note', t.note,
				'attachment_url', t.attachment_url, 'audio_note_url', t.audio_note_url,
				'audio_note_duration', t.audio_note_duration,
				'encrypted_task_key_for_creator', t.encrypted_task_key_for_creator,
				'encrypted_task_key_for_assignee', t.encrypted_task_key_for_assignee,
				'encrypted_payload', t.encrypted_payload, 'payload_iv', t.payload_iv,
				'priority', t.priority, 'status', t.status, 'due_at', DATE_FORMAT(t.due_at, '%Y-%m-%dT%H:%i:%sZ'),
				'remind_before', t.remind_before, 'repeat_pattern', t.repeat_pattern,
				'read_state', t.read_state, 'created_at', DATE_FORMAT(t.created_at, '%Y-%m-%dT%H:%i:%sZ'),
				'updated_at', DATE_FORMAT(t.updated_at, '%Y-%m-%dT%H:%i:%sZ'), 'completed_at', DATE_FORMAT(t.completed_at, '%Y-%m-%dT%H:%i:%sZ'),
				'creator_name', creator.name, 'creator_phone', creator.phone_number,
				'creator_avatar', creator.avatar_url, 'assignee_name', assignee.name,
				'assignee_avatar', assignee.avatar_url
			)
		FROM user_sync_state s
		JOIN tasks t ON t.id = ?
		LEFT JOIN users creator ON creator.id = t.creator_id
		LEFT JOIN users assignee ON assignee.id = t.assignee_id
		WHERE s.user_id = ?`, actor, previousDue, taskID, userID)
	return err
}

func canReschedule(status string) bool { return status == "upcoming" }

func taskParticipants(t *Task) []int64 {
	ids := []int64{t.CreatorID}
	if t.AssigneeID != nil && *t.AssigneeID != t.CreatorID {
		ids = append(ids, *t.AssigneeID)
	}
	return ids
}
