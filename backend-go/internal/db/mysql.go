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
	return nil
}
