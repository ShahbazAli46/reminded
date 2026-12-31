package db

import (
	"database/sql"
	"fmt"
	"os"
	"time"

	_ "github.com/go-sql-driver/mysql"
	"reminder-backend-go/internal/config"
)

// Connect opens a MySQL connection pool matching the configured limits and verifies connectivity.
// multiStatements is disabled at runtime for SQL-injection defense-in-depth.
func Connect(cfg config.DBConfig) (*sql.DB, error) {
	return openMySQL(cfg, false)
}

// ConnectForMigration opens a MySQL connection with multiStatements enabled solely for InitSchema.
func ConnectForMigration(cfg config.DBConfig) (*sql.DB, error) {
	return openMySQL(cfg, true)
}

func openMySQL(cfg config.DBConfig, multiStatements bool) (*sql.DB, error) {
	dsn := fmt.Sprintf(
		"%s:%s@tcp(%s:%d)/%s?parseTime=true&charset=utf8mb4&collation=utf8mb4_unicode_ci",
		cfg.User,
		cfg.Password,
		cfg.Host,
		cfg.Port,
		cfg.Database,
	)
	if multiStatements {
		dsn += "&multiStatements=true"
	}

	pool, err := sql.Open("mysql", dsn)
	if err != nil {
		return nil, fmt.Errorf("open mysql: %w", err)
	}

	limit := cfg.ConnectionLimit
	if limit <= 0 {
		limit = 10
	}
	pool.SetMaxOpenConns(limit)
	pool.SetMaxIdleConns(limit)
	pool.SetConnMaxLifetime(30 * time.Minute)
	pool.SetConnMaxIdleTime(5 * time.Minute)

	if err := pool.Ping(); err != nil {
		_ = pool.Close()
		return nil, fmt.Errorf("ping mysql: %w", err)
	}

	return pool, nil
}

// InitSchema executes the SQL schema file against the connected database.
func InitSchema(pool *sql.DB, schemaPath string) error {
	raw, err := os.ReadFile(schemaPath)
	if err != nil {
		return fmt.Errorf("read schema %s: %w", schemaPath, err)
	}
	if _, err := pool.Exec(string(raw)); err != nil {
		return fmt.Errorf("exec schema: %w", err)
	}
	// CREATE TABLE IF NOT EXISTS does not update an existing tasks enum.
	// Keep the migration here so existing Go deployments can accept declined tasks.
	if _, err := pool.Exec(`ALTER TABLE tasks MODIFY COLUMN status ENUM('upcoming', 'pending', 'done_pending_confirmation', 'completed', 'cancelled', 'declined') NOT NULL DEFAULT 'upcoming'`); err != nil {
		return fmt.Errorf("migrate task status enum: %w", err)
	}
	// Widen otp_code for HMAC-SHA256 hashes and add session/idempotency columns on existing DBs.
	if _, err := pool.Exec(`ALTER TABLE otps MODIFY COLUMN otp_code VARCHAR(128) NOT NULL`); err != nil {
		return fmt.Errorf("migrate otps.otp_code width: %w", err)
	}
	if err := ensureColumn(pool, "otps", "session_id", "VARCHAR(64) DEFAULT NULL"); err != nil {
		return err
	}
	if err := ensureColumn(pool, "otps", "idempotency_key", "VARCHAR(128) DEFAULT NULL"); err != nil {
		return err
	}
	if err := ensureIndex(pool, "otps", "idx_otp_session", "(`session_id`)"); err != nil {
		return err
	}
	if err := ensureIndex(pool, "otps", "idx_otp_idempotency", "(`phone_number`, `idempotency_key`)"); err != nil {
		return err
	}
	return nil
}

func ensureColumn(pool *sql.DB, table, column, definition string) error {
	var count int
	if err := pool.QueryRow(
		`SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
		table, column,
	).Scan(&count); err != nil {
		return fmt.Errorf("check column %s.%s: %w", table, column, err)
	}
	if count > 0 {
		return nil
	}
	if _, err := pool.Exec(fmt.Sprintf("ALTER TABLE `%s` ADD COLUMN `%s` %s", table, column, definition)); err != nil {
		return fmt.Errorf("add column %s.%s: %w", table, column, err)
	}
	return nil
}

func ensureIndex(pool *sql.DB, table, indexName, columnsSQL string) error {
	var count int
	if err := pool.QueryRow(
		`SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
		table, indexName,
	).Scan(&count); err != nil {
		return fmt.Errorf("check index %s.%s: %w", table, indexName, err)
	}
	if count > 0 {
		return nil
	}
	if _, err := pool.Exec(fmt.Sprintf("ALTER TABLE `%s` ADD INDEX `%s` %s", table, indexName, columnsSQL)); err != nil {
		return fmt.Errorf("add index %s.%s: %w", table, indexName, err)
	}
	return nil
}
