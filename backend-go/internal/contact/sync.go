package contact

import (
	"context"
	"database/sql"
)

// PublishContactChange places a relation snapshot in the receiver's cursor feed.
func PublishContactChange(ctx context.Context, tx *sql.Tx, senderID, receiverID, feedUserID int64) error {
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO user_sync_state (user_id) VALUES (?) ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)`, feedUserID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE user_sync_state SET latest_sequence = latest_sequence + 1 WHERE user_id = ?`, feedUserID); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `
		INSERT INTO user_sync_changes (user_id, sequence, entity, operation, entity_id, payload)
		SELECT s.user_id, s.latest_sequence, 'contact', 'upsert', CAST(r.id AS CHAR),
			JSON_OBJECT(
				'id', r.id, 'sender_id', r.sender_id, 'receiver_id', r.receiver_id,
				'status', r.status, 'created_at', r.created_at, 'updated_at', r.updated_at,
				'sender_name', sender.name, 'sender_phone', sender.phone_number,
				'sender_avatar', sender.avatar_url, 'receiver_name', receiver.name,
				'receiver_phone', receiver.phone_number, 'receiver_avatar', receiver.avatar_url
			)
		FROM user_sync_state s
		JOIN contacts_relations r ON r.sender_id = ? AND r.receiver_id = ?
		LEFT JOIN users sender ON sender.id = r.sender_id
		LEFT JOIN users receiver ON receiver.id = r.receiver_id
		WHERE s.user_id = ?`, senderID, receiverID, feedUserID)
	return err
}
