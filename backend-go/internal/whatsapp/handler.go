package whatsapp

import (
	"encoding/json"
	"net/http"

	"reminder-backend-go/internal/config"
	"reminder-backend-go/internal/middleware"
	"reminder-backend-go/internal/utils"
)

type connectCodeRequest struct {
	PhoneNumber string `json:"phoneNumber"`
}

type sendTestRequest struct {
	PhoneNumber string `json:"phoneNumber"`
	Message     string `json:"message"`
}

// RegisterRoutes mounts all /api/v1/whatsapp admin endpoints onto mux.
func RegisterRoutes(mux *http.ServeMux, cfg *config.Config, svc *Service) {
	requireAdmin := middleware.RequireAdminAuth(cfg.AdminAPIKey)

	mux.Handle("GET /api/v1/whatsapp/status", requireAdmin(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		utils.WriteJSON(w, http.StatusOK, map[string]any{
			"success": true,
			"data":    svc.GetStatus(),
		})
	})))

	mux.Handle("POST /api/v1/whatsapp/connect-code", requireAdmin(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req connectCodeRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.PhoneNumber == "" {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", "phoneNumber is required")
			return
		}

		code, status, err := svc.ConnectWithPairingCode(r.Context(), req.PhoneNumber)
		if err != nil {
			utils.WriteError(w, http.StatusBadRequest, err.Error(), nil)
			return
		}

		msg := "Enter this pairing code in WhatsApp -> Linked Devices -> Link with phone number instead."
		if status == StatusReady {
			msg = "WhatsApp is already connected."
		}

		utils.WriteJSON(w, http.StatusOK, map[string]any{
			"success": true,
			"data": map[string]any{
				"pairingCode": code,
				"status":      status,
				"message":     msg,
			},
		})
	})))

	mux.Handle("POST /api/v1/whatsapp/send-test", requireAdmin(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req sendTestRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.PhoneNumber == "" || req.Message == "" {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", "phoneNumber and message are required")
			return
		}

		msgID, err := svc.SendMessage(r.Context(), req.PhoneNumber, req.Message)
		if err != nil {
			utils.WriteError(w, http.StatusBadRequest, err.Error(), nil)
			return
		}

		utils.WriteJSON(w, http.StatusOK, map[string]any{
			"success": true,
			"data": map[string]any{
				"messageId": msgID,
			},
		})
	})))

	mux.Handle("POST /api/v1/whatsapp/disconnect", requireAdmin(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = svc.Disconnect(r.Context())
		utils.WriteJSON(w, http.StatusOK, map[string]any{
			"success": true,
			"data":    svc.GetStatus(),
		})
	})))
}
