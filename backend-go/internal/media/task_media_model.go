package media

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"strconv"
	"strings"

	"github.com/google/uuid"
)

// Uploads precede creation. Bind each server-generated object ID to its uploader
// so a different account cannot attach a private object by submitting its ID.
func uploadProof(secret string, creatorID int64, objectID string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte("remindd:media-upload:v1:" + strconv.FormatInt(creatorID, 10) + ":" + objectID))
	return hex.EncodeToString(mac.Sum(nil))
}

func ValidUploads(secret string, creatorID int64, ids []string, proofs map[string]string) bool {
	if len(ids) > 10 || len(proofs) != len(ids) {
		return false
	}
	seen := make(map[string]bool)
	for _, id := range ids {
		if seen[id] || len(id) != 36 || uuid.Validate(id) != nil || !hmac.Equal([]byte(proofs[id]), []byte(uploadProof(secret, creatorID, id))) {
			return false
		}
		seen[id] = true
	}
	return true
}

func RegisterTaskMedia(ctx context.Context, tx *sql.Tx, taskID string, objectIDs []string) error {
	if len(objectIDs) == 0 {
		return nil
	}
	placeholders := make([]string, len(objectIDs))
	args := make([]any, 0, len(objectIDs)*2)
	for i, id := range objectIDs {
		placeholders[i] = "(?, ?)"
		args = append(args, taskID, id)
	}
	query := "INSERT INTO task_media (task_id, object_id) VALUES " + strings.Join(placeholders, ", ")
	_, err := tx.ExecContext(ctx, query, args...)
	return err
}

func FindObjectIDs(ctx context.Context, pool *sql.DB, taskID string) ([]string, error) {
	rows, err := pool.QueryContext(ctx, "SELECT object_id FROM task_media WHERE task_id = ?", taskID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func TaskMediaExists(ctx context.Context, pool *sql.DB, taskID, objectID string) (bool, error) {
	var found string
	err := pool.QueryRowContext(
		ctx,
		"SELECT object_id FROM task_media WHERE task_id = ? AND object_id = ? LIMIT 1",
		taskID, objectID,
	).Scan(&found)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}
