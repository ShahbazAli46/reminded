package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"reminder-backend-go/internal/appcontrol"
	"reminder-backend-go/internal/auth"
	"reminder-backend-go/internal/chat"
	"reminder-backend-go/internal/config"
	"reminder-backend-go/internal/contact"
	"reminder-backend-go/internal/db"
	"reminder-backend-go/internal/fcm"
	"reminder-backend-go/internal/media"
	"reminder-backend-go/internal/middleware"
	"reminder-backend-go/internal/sync"
	"reminder-backend-go/internal/task"
	"reminder-backend-go/internal/utils"
	"reminder-backend-go/internal/whatsapp"
)

func main() {
	initDB := flag.Bool("init-db", false, "Initialize database schema before starting")
	schemaPath := flag.String("schema", "schema.sql", "Path to schema.sql")
	flag.Parse()

	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("config error: %v", err)
	}

	pool, err := db.Connect(cfg.DB)
	if err != nil {
		log.Fatalf("database connection error: %v", err)
	}
	defer pool.Close()

	if *initDB {
		migrationPool, err := db.ConnectForMigration(cfg.DB)
		if err != nil {
			log.Fatalf("schema migration connection error: %v", err)
		}
		if err := db.InitSchema(migrationPool, *schemaPath); err != nil {
			_ = migrationPool.Close()
			log.Fatalf("schema init error: %v", err)
		}
		_ = migrationPool.Close()
		log.Println("Database schema initialized successfully.")
	}

	fcmSvc := fcm.NewService(pool, cfg)
	waSvc := whatsapp.NewService(cfg.WhatsApp)
	defer waSvc.Close()
	go waSvc.AutoConnect(context.Background())

	mux := http.NewServeMux()
	startTime := time.Now()

	healthHandler := func(w http.ResponseWriter, r *http.Request) {
		utils.WriteJSON(w, http.StatusOK, map[string]any{
			"status":    "ok",
			"service":   "reminder-backend-go",
			"uptime":    time.Since(startTime).Seconds(),
			"timestamp": time.Now().UTC().Format(time.RFC3339),
		})
	}
	mux.HandleFunc("GET /health", healthHandler)
	mux.HandleFunc("GET /api/health", healthHandler)
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		utils.WriteJSON(w, http.StatusOK, map[string]any{
			"message": "Reminder++ API is running.",
			"version": "1.0.0",
			"endpoints": map[string]string{
				"health":     "/api/health",
				"appControl": "/api/v1/app-control",
			},
		})
	})

	r2Svc := media.NewR2Service(cfg.R2)
	auth.RegisterRoutes(mux, pool, cfg, waSvc, r2Svc)
	whatsapp.RegisterRoutes(mux, cfg, waSvc)
	contact.RegisterRoutes(mux, pool, cfg)
	appcontrol.RegisterRoutes(mux, pool, cfg)
	chatSvc := chat.NewService(pool, fcmSvc)
	task.RegisterRoutes(mux, pool, cfg, fcmSvc, chatSvc)
	sync.RegisterRoutes(mux, pool, cfg)
	media.RegisterRoutes(mux, pool, cfg)
	chat.RegisterRoutes(mux, pool, cfg, chatSvc)

	handler := middleware.CORS(cfg.CORSOrigins)(mux)

	srv := &http.Server{
		Addr:              fmt.Sprintf(":%d", cfg.Port),
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("Reminder++ Go backend listening on :%d (%s)", cfg.Port, cfg.NodeEnv)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("server error: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	log.Println("Shutting down server...")
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		log.Printf("graceful shutdown error: %v", err)
	}
}
