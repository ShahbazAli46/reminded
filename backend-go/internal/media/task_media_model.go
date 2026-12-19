package media

import (
	"context"
	"database/sql"
	"strings"
)

func RegisterTaskMedia(ctx context.Context, pool *sql.DB, taskID string, objectIDs []string) error {
	if len(objectIDs) == 0 {
		return nil
	}
	placeholders := make([]string, len(objectIDs))
	args := make([]any, 0, len(objectIDs)*2)
	for i, id := range objectIDs {
		placeholders[i] = "(?, ?)"
		args = append(args, taskID, id)
	}
	query := "INSERT IGNORE INTO task_media (task_id, object_id) VALUES " + strings.Join(placeholders, ", ")
	_, err := pool.ExecContext(ctx, query, args...)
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
