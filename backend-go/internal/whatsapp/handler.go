package whatsapp

import (
	"encoding/json"
	"net/http"

	"reminder-backend-go/internal/config"
	"reminder-backend-go/internal/middleware"
	"reminder-backend-go/internal/utils"
)

type sendTestRequest struct {
	PhoneNumber string `json:"phoneNumber"`
	Message     string `json:"message"`
	OTPCode     string `json:"otpCode"`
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

	mux.Handle("POST /api/v1/whatsapp/send-test", requireAdmin(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req sendTestRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.PhoneNumber == "" || (req.Message == "" && req.OTPCode == "") {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", "phoneNumber and either message or otpCode are required")
			return
		}

		var (
			msgID string
			err   error
		)
		if req.OTPCode != "" {
			msgID, err = svc.SendOTP(r.Context(), req.PhoneNumber, req.OTPCode)
		} else {
			msgID, err = svc.SendMessage(r.Context(), req.PhoneNumber, req.Message)
		}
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
}
