package auth

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"reminder-backend-go/internal/config"
	"reminder-backend-go/internal/media"
	"reminder-backend-go/internal/middleware"
	"reminder-backend-go/internal/utils"
	"reminder-backend-go/internal/whatsapp"
)

type User struct {
	ID          int64   `json:"id"`
	PhoneNumber string  `json:"phoneNumber"`
	Name        *string `json:"name"`
	AvatarURL   *string `json:"avatarUrl"`
	PublicKey   string  `json:"publicKey"`
}

type sendOtpRequest struct {
	PhoneNumber string `json:"phoneNumber"`
}

type verifyOtpRequest struct {
	PhoneNumber string `json:"phoneNumber"`
	OtpCode     string `json:"otpCode"`
	PublicKey   string `json:"publicKey"`
	FCMToken    string `json:"fcmToken"`
	Platform    string `json:"platform"`
}

type profileUpdateRequest struct {
	Name              *string `json:"name"`
	AvatarURL         *string `json:"avatarUrl"`
	AvatarUploadProof string  `json:"avatarUploadProof,omitempty"`
}

type checkNumberRequest struct {
	PhoneNumber string `json:"phoneNumber"`
}

type checkNumbersRequest struct {
	PhoneNumbers []string `json:"phoneNumbers"`
}

type fcmTokenRequest struct {
	FCMToken string `json:"fcmToken"`
	Platform string `json:"platform"`
}

type unregisterFcmRequest struct {
	FCMToken string `json:"fcmToken"`
}

// RegisterRoutes mounts all /api/v1/auth endpoints onto mux.
func RegisterRoutes(mux *http.ServeMux, pool *sql.DB, cfg *config.Config, wa *whatsapp.Service, r2Services ...*media.R2Service) {
	requireAuth := middleware.RequireUserAuth(cfg.JWTSecret)
	sendOtpLimit := middleware.RateLimitByIP(20, 10)
	verifyOtpLimit := middleware.RateLimitByIP(30, 15)

	var r2 *media.R2Service
	if len(r2Services) > 0 {
		r2 = r2Services[0]
	}

	mux.Handle("POST /api/v1/auth/send-otp", sendOtpLimit(http.HandlerFunc(handleSendOTP(pool, cfg, wa))))
	mux.Handle("POST /api/v1/auth/verify-otp", verifyOtpLimit(http.HandlerFunc(handleVerifyOTP(pool, cfg))))

	mux.Handle("POST /api/v1/auth/check-number", requireAuth(http.HandlerFunc(handleCheckNumber(pool))))
	mux.Handle("POST /api/v1/auth/check-numbers", requireAuth(http.HandlerFunc(handleCheckNumbers(pool))))
	mux.Handle("GET /api/v1/auth/me", requireAuth(http.HandlerFunc(handleGetMe(pool))))
	mux.Handle("POST /api/v1/auth/profile", requireAuth(http.HandlerFunc(handleUpdateProfile(pool, cfg.JWTSecret, r2))))
	mux.Handle("POST /api/v1/auth/avatar/upload-url", requireAuth(http.HandlerFunc(handleCreateAvatarUploadURL(r2, cfg.JWTSecret))))
	mux.Handle("GET /api/v1/auth/avatar/{objectId}", http.HandlerFunc(handleGetAvatar(r2)))
	mux.Handle("DELETE /api/v1/auth/avatar", requireAuth(http.HandlerFunc(handleDeleteAvatar(pool, r2))))
	mux.Handle("POST /api/v1/auth/fcm-token", requireAuth(http.HandlerFunc(handleRegisterFCM(pool))))
	mux.Handle("DELETE /api/v1/auth/fcm-token", requireAuth(http.HandlerFunc(handleUnregisterFCM(pool))))
	mux.Handle("POST /api/v1/auth/test-notification", requireAuth(http.HandlerFunc(handleTestNotification())))
	mux.Handle("DELETE /api/v1/auth/account", requireAuth(http.HandlerFunc(handleDeleteAccount(pool))))
}

func handleSendOTP(pool *sql.DB, cfg *config.Config, wa *whatsapp.Service) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req sendOtpRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", nil)
			return
		}
		if len(req.PhoneNumber) < 6 || len(req.PhoneNumber) > 30 {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", "phoneNumber must be 6-30 characters")
			return
		}

		normalized := utils.NormalizePhoneNumber(req.PhoneNumber)
		isDev := cfg.NodeEnv == "development" || cfg.NodeEnv == "test"

		if !isDev {
			var createdAt time.Time
			err := pool.QueryRow(
				`SELECT created_at FROM otps WHERE phone_number = ? AND created_at > NOW() - INTERVAL 5 MINUTE ORDER BY id DESC LIMIT 1`,
				normalized,
			).Scan(&createdAt)
			if err == nil {
				elapsed := int(time.Since(createdAt).Seconds())
				remaining := 300 - elapsed
				if remaining < 1 {
					remaining = 1
				}
				utils.WriteError(w, http.StatusTooManyRequests, fmt.Sprintf("Please wait %d seconds before requesting a new code.", remaining), nil)
				return
			}
		}

		otpCode, err := utils.GenerateOTP()
		if err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to generate verification code", nil)
			return
		}

		_, _ = pool.Exec("DELETE FROM otps WHERE phone_number = ?", normalized)
		expiresAt := time.Now().Add(5 * time.Minute)
		if _, err := pool.Exec(
			`INSERT INTO otps (phone_number, otp_code, expires_at, verified, attempts) VALUES (?, ?, ?, 0, 0)`,
			normalized, otpCode, expiresAt,
		); err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to store verification code", nil)
			return
		}

		whatsappSent := false
		if wa != nil && wa.IsReady() {
			if _, err := wa.SendOTP(r.Context(), normalized, otpCode); err != nil {
				log.Printf("[WhatsApp] Failed to send OTP to %s: %v", normalized, err)
			} else {
				whatsappSent = true
			}
		}

		data := map[string]any{
			"phoneNumber":      normalized,
			"expiresInSeconds": 300,
			"whatsappSent":     whatsappSent,
		}
		if isDev {
			data["devCode"] = otpCode
		}
		utils.WriteSuccess(w, http.StatusOK, data, "Verification code sent successfully.", nil)
	}
}

func handleVerifyOTP(pool *sql.DB, cfg *config.Config) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req verifyOtpRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", nil)
			return
		}
		if len(req.PhoneNumber) < 6 || len(req.PhoneNumber) > 30 || len(req.OtpCode) < 4 || len(req.OtpCode) > 10 || len(req.PublicKey) < 10 || len(req.PublicKey) > 256 {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", nil)
			return
		}

		normalized := utils.NormalizePhoneNumber(req.PhoneNumber)
		enteredCode := strings.TrimSpace(req.OtpCode)
		isDevBypass := (cfg.NodeEnv == "development" || cfg.NodeEnv == "test") && enteredCode == "123456"

		if !isDevBypass {
			var otpID int64
			var storedCode string
			var attempts int
			err := pool.QueryRow(
				`SELECT id, otp_code, attempts FROM otps WHERE phone_number = ? AND expires_at > NOW() ORDER BY id DESC LIMIT 1`,
				normalized,
			).Scan(&otpID, &storedCode, &attempts)
			if errors.Is(err, sql.ErrNoRows) {
				utils.WriteError(w, http.StatusBadRequest, "No active verification code found or code has expired. Please request a new one.", nil)
				return
			} else if err != nil {
				utils.WriteError(w, http.StatusInternalServerError, "OTP verification failed", nil)
				return
			}

			if storedCode != enteredCode {
				_, _ = pool.Exec("UPDATE otps SET attempts = attempts + 1 WHERE id = ?", otpID)
				attempts++
				if attempts >= 5 {
					_, _ = pool.Exec("DELETE FROM otps WHERE phone_number = ?", normalized)
					utils.WriteError(w, http.StatusBadRequest, "Too many failed attempts. This code has been invalidated. Please request a new one.", nil)
					return
				}
				remaining := 5 - attempts
				utils.WriteError(w, http.StatusBadRequest, fmt.Sprintf("Invalid verification code. %d attempt(s) remaining.", remaining), nil)
				return
			}
		}

		var user User
		isNewUser := false
		err := pool.QueryRow(
			"SELECT id, phone_number, name, avatar_url, public_key FROM users WHERE phone_number = ? LIMIT 1",
			normalized,
		).Scan(&user.ID, &user.PhoneNumber, &user.Name, &user.AvatarURL, &user.PublicKey)

		if errors.Is(err, sql.ErrNoRows) {
			isNewUser = true
			phoneHash := utils.HashPhoneNumber(normalized)
			_, err = pool.Exec(
				`INSERT INTO users (phone_number, phone_hash, public_key) VALUES (?, ?, ?)
				 ON DUPLICATE KEY UPDATE public_key = VALUES(public_key), updated_at = CURRENT_TIMESTAMP`,
				normalized, phoneHash, req.PublicKey,
			)
			if err != nil {
				utils.WriteError(w, http.StatusInternalServerError, "Failed to create user", nil)
				return
			}
			_ = pool.QueryRow(
				"SELECT id, phone_number, name, avatar_url, public_key FROM users WHERE phone_number = ? LIMIT 1",
				normalized,
			).Scan(&user.ID, &user.PhoneNumber, &user.Name, &user.AvatarURL, &user.PublicKey)
		} else if err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to load user", nil)
			return
		} else {
			if req.PublicKey != "" && user.PublicKey != req.PublicKey {
				_, _ = pool.Exec("UPDATE users SET public_key = ? WHERE id = ?", req.PublicKey, user.ID)
				user.PublicKey = req.PublicKey
			}
			if user.Name == nil || *user.Name == "" {
				isNewUser = true
			}
		}

		if req.FCMToken != "" {
			platform := req.Platform
			if platform == "" {
				platform = "android"
			}
			_ = registerDevice(pool, user.ID, req.FCMToken, platform)
		}

		claims := jwt.MapClaims{
			"userId":      user.ID,
			"phoneNumber": user.PhoneNumber,
			"exp":         time.Now().Add(90 * 24 * time.Hour).Unix(),
		}
		token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
		signedToken, err := token.SignedString([]byte(cfg.JWTSecret))
		if err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to sign session token", nil)
			return
		}

		if !isDevBypass {
			_, _ = pool.Exec("DELETE FROM otps WHERE phone_number = ?", normalized)
		}

		utils.WriteSuccess(w, http.StatusOK, map[string]any{
			"token":     signedToken,
			"user":      user,
			"isNewUser": isNewUser,
		}, "Phone number verified successfully.", nil)
	}
}

func handleGetMe(pool *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		authUser, ok := middleware.UserFromContext(r.Context())
		if !ok {
			utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
			return
		}

		var user User
		err := pool.QueryRow(
			"SELECT id, phone_number, name, avatar_url, public_key FROM users WHERE id = ? LIMIT 1",
			authUser.UserID,
		).Scan(&user.ID, &user.PhoneNumber, &user.Name, &user.AvatarURL, &user.PublicKey)
		if errors.Is(err, sql.ErrNoRows) {
			utils.WriteError(w, http.StatusNotFound, "User not found", nil)
			return
		} else if err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to fetch user", nil)
			return
		}

		utils.WriteSuccess(w, http.StatusOK, user, "", nil)
	}
}

func handleUpdateProfile(pool *sql.DB, jwtSecret string, r2 *media.R2Service) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		authUser, ok := middleware.UserFromContext(r.Context())
		if !ok {
			utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
			return
		}

		var req profileUpdateRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", nil)
			return
		}

		if req.Name != nil {
			name := strings.TrimSpace(*req.Name)
			if name == "" || len(name) > 100 {
				utils.WriteError(w, http.StatusBadRequest, "Validation failed", "name must be 1-100 characters")
				return
			}
			if _, err := pool.Exec("UPDATE users SET name = ? WHERE id = ?", name, authUser.UserID); err != nil {
				utils.WriteError(w, http.StatusInternalServerError, "Failed to update profile name", nil)
				return
			}
		}

		var oldAvatarToDelete string
		if req.AvatarURL != nil {
			nextAvatar := strings.TrimSpace(*req.AvatarURL)
			var currentAvatar sql.NullString
			if err := pool.QueryRow("SELECT avatar_url FROM users WHERE id = ? LIMIT 1", authUser.UserID).Scan(&currentAvatar); err != nil {
				if errors.Is(err, sql.ErrNoRows) {
					utils.WriteError(w, http.StatusNotFound, "User not found", nil)
					return
				}
				utils.WriteError(w, http.StatusInternalServerError, "Failed to load profile", nil)
				return
			}

			if nextAvatar == "" {
				if _, err := pool.Exec("UPDATE users SET avatar_url = NULL WHERE id = ?", authUser.UserID); err != nil {
					utils.WriteError(w, http.StatusInternalServerError, "Failed to remove avatar", nil)
					return
				}
				if currentAvatar.Valid {
					if oldID, ok := extractAvatarObjectID(currentAvatar.String); ok {
						oldAvatarToDelete = oldID
					}
				}
			} else {
				if len(nextAvatar) > maxAvatarURLLen {
					utils.WriteError(w, http.StatusBadRequest, "Invalid avatar URL", nil)
					return
				}
				if newID, isManaged := extractAvatarObjectID(nextAvatar); isManaged {
					isSame := currentAvatar.Valid && currentAvatar.String == nextAvatar
					if !isSame && !validAvatarUploadProof(jwtSecret, authUser.UserID, newID, req.AvatarUploadProof) {
						utils.WriteError(w, http.StatusForbidden, "Invalid avatar upload proof", nil)
						return
					}
					if _, err := pool.Exec("UPDATE users SET avatar_url = ? WHERE id = ?", nextAvatar, authUser.UserID); err != nil {
						utils.WriteError(w, http.StatusInternalServerError, "Failed to update avatar", nil)
						return
					}
					if currentAvatar.Valid && currentAvatar.String != nextAvatar {
						if oldID, ok := extractAvatarObjectID(currentAvatar.String); ok {
							oldAvatarToDelete = oldID
						}
					}
				} else if strings.HasPrefix(nextAvatar, "https://") || strings.HasPrefix(nextAvatar, "http://") {
					if _, err := pool.Exec("UPDATE users SET avatar_url = ? WHERE id = ?", nextAvatar, authUser.UserID); err != nil {
						utils.WriteError(w, http.StatusInternalServerError, "Failed to update avatar", nil)
						return
					}
					if currentAvatar.Valid {
						if oldID, ok := extractAvatarObjectID(currentAvatar.String); ok {
							oldAvatarToDelete = oldID
						}
					}
				} else {
					utils.WriteError(w, http.StatusBadRequest, "Invalid avatar URL", nil)
					return
				}
			}
		}

		if r2 != nil && oldAvatarToDelete != "" {
			if err := r2.DeleteAvatar(r.Context(), oldAvatarToDelete); err != nil {
				log.Printf("[Avatar] Failed to delete replaced R2 avatar %s: %v", oldAvatarToDelete, err)
			}
		}

		var user User
		if err := pool.QueryRow(
			"SELECT id, phone_number, name, avatar_url, public_key FROM users WHERE id = ? LIMIT 1",
			authUser.UserID,
		).Scan(&user.ID, &user.PhoneNumber, &user.Name, &user.AvatarURL, &user.PublicKey); err != nil {
			utils.WriteError(w, http.StatusNotFound, "User not found", nil)
			return
		}

		utils.WriteSuccess(w, http.StatusOK, user, "Profile updated successfully.", nil)
	}
}

func handleCheckNumber(pool *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req checkNumberRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || len(req.PhoneNumber) < 6 || len(req.PhoneNumber) > 30 {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", nil)
			return
		}

		normalized := utils.NormalizePhoneNumber(req.PhoneNumber)
		var u struct {
			ID        int64   `json:"id"`
			Name      *string `json:"name"`
			AvatarURL *string `json:"avatarUrl"`
			PublicKey string  `json:"publicKey"`
		}
		err := pool.QueryRow(
			"SELECT id, name, avatar_url, public_key FROM users WHERE phone_number = ? LIMIT 1",
			normalized,
		).Scan(&u.ID, &u.Name, &u.AvatarURL, &u.PublicKey)

		if errors.Is(err, sql.ErrNoRows) {
			utils.WriteSuccess(w, http.StatusOK, map[string]any{"isRegistered": false, "user": nil}, "", nil)
			return
		} else if err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to check number", nil)
			return
		}

		utils.WriteSuccess(w, http.StatusOK, map[string]any{"isRegistered": true, "user": u}, "", nil)
	}
}

func handleCheckNumbers(pool *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req checkNumbersRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || len(req.PhoneNumbers) > 5000 {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", nil)
			return
		}

		result := make(map[string]any)
		const chunkSize = 500
		for i := 0; i < len(req.PhoneNumbers); i += chunkSize {
			end := i + chunkSize
			if end > len(req.PhoneNumbers) {
				end = len(req.PhoneNumbers)
			}
			chunk := req.PhoneNumbers[i:end]
			if len(chunk) == 0 {
				continue
			}

			placeholders := make([]string, len(chunk))
			args := make([]any, len(chunk))
			for j, p := range chunk {
				placeholders[j] = "?"
				args[j] = utils.NormalizePhoneNumber(p)
			}

			query := fmt.Sprintf(
				"SELECT id, phone_number, name, avatar_url, public_key FROM users WHERE phone_number IN (%s)",
				strings.Join(placeholders, ","),
			)
			rows, err := pool.Query(query, args...)
			if err != nil {
				utils.WriteError(w, http.StatusInternalServerError, "Failed to check numbers", nil)
				return
			}

			for rows.Next() {
				var id int64
				var phone, pubKey string
				var name, avatar *string
				if err := rows.Scan(&id, &phone, &name, &avatar, &pubKey); err == nil {
					result[phone] = map[string]any{
						"id":        id,
						"name":      name,
						"avatarUrl": avatar,
						"publicKey": pubKey,
					}
				}
			}
			_ = rows.Close()
		}

		utils.WriteSuccess(w, http.StatusOK, result, "", nil)
	}
}

func handleRegisterFCM(pool *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		authUser, ok := middleware.UserFromContext(r.Context())
		if !ok {
			utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
			return
		}

		var req fcmTokenRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || len(req.FCMToken) < 5 {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", nil)
			return
		}
		platform := req.Platform
		if platform == "" {
			platform = "android"
		}
		if err := registerDevice(pool, authUser.UserID, req.FCMToken, platform); err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to register FCM token", nil)
			return
		}

		utils.WriteSuccess(w, http.StatusOK, nil, "FCM device token registered successfully.", nil)
	}
}

func handleUnregisterFCM(pool *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		authUser, ok := middleware.UserFromContext(r.Context())
		if !ok {
			utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
			return
		}

		var req unregisterFcmRequest
		_ = json.NewDecoder(r.Body).Decode(&req)

		if req.FCMToken != "" {
			_, _ = pool.Exec("DELETE FROM user_devices WHERE user_id = ? AND fcm_token = ?", authUser.UserID, req.FCMToken)
		} else {
			_, _ = pool.Exec("DELETE FROM user_devices WHERE user_id = ?", authUser.UserID)
		}

		utils.WriteSuccess(w, http.StatusOK, nil, "Device push token unregistered successfully.", nil)
	}
}

func handleTestNotification() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		utils.WriteSuccess(w, http.StatusOK, nil, "Test notification triggered.", nil)
	}
}

func handleDeleteAccount(pool *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		authUser, ok := middleware.UserFromContext(r.Context())
		if !ok {
			utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
			return
		}

		tx, err := pool.BeginTx(r.Context(), nil)
		if err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to start transaction", nil)
			return
		}
		defer func() { _ = tx.Rollback() }()

		var phoneNumber string
		err = tx.QueryRowContext(r.Context(), "SELECT phone_number FROM users WHERE id = ? LIMIT 1", authUser.UserID).Scan(&phoneNumber)
		if errors.Is(err, sql.ErrNoRows) {
			utils.WriteError(w, http.StatusNotFound, "User not found", nil)
			return
		} else if err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to look up user", nil)
			return
		}

		if _, err := tx.ExecContext(r.Context(), "DELETE FROM otps WHERE phone_number = ?", phoneNumber); err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to delete OTP records", nil)
			return
		}
		if _, err := tx.ExecContext(r.Context(), "DELETE FROM user_sync_changes WHERE user_id = ?", authUser.UserID); err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to delete sync changes", nil)
			return
		}
		if _, err := tx.ExecContext(r.Context(), "DELETE FROM user_sync_state WHERE user_id = ?", authUser.UserID); err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to delete sync state", nil)
			return
		}
		if _, err := tx.ExecContext(r.Context(), "DELETE FROM users WHERE id = ?", authUser.UserID); err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to delete user", nil)
			return
		}

		if err := tx.Commit(); err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to commit account deletion", nil)
			return
		}

		utils.WriteSuccess(w, http.StatusOK, nil, "Account deleted successfully.", nil)
	}
}

func registerDevice(pool *sql.DB, userID int64, fcmToken, platform string) error {
	_, _ = pool.Exec("DELETE FROM user_devices WHERE fcm_token = ?", fcmToken)
	if _, err := pool.Exec(
		`INSERT INTO user_devices (user_id, fcm_token, platform) VALUES (?, ?, ?)
		 ON DUPLICATE KEY UPDATE platform = VALUES(platform), updated_at = CURRENT_TIMESTAMP`,
		userID, fcmToken, platform,
	); err != nil {
		return err
	}
	_, _ = pool.Exec(
		`DELETE FROM user_devices WHERE user_id = ? AND id NOT IN (
		   SELECT id FROM (SELECT id FROM user_devices WHERE user_id = ? ORDER BY updated_at DESC LIMIT 5) AS recent
		 )`,
		userID, userID,
	)
	return nil
}
