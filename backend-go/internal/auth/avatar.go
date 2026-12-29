package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"

	"github.com/google/uuid"
	"reminder-backend-go/internal/media"
	"reminder-backend-go/internal/middleware"
	"reminder-backend-go/internal/utils"
)

const (
	maxAvatarBytes  = 5 * 1024 * 1024
	avatarURLPrefix = "/api/v1/auth/avatar/"
	maxAvatarURLLen = 500
)

var allowedAvatarTypes = map[string]bool{
	"image/jpeg": true,
	"image/png":  true,
	"image/webp": true,
}

type avatarUploadURLRequest struct {
	ContentType string `json:"contentType"`
	Size        int64  `json:"size"`
}

func normalizeAvatarContentType(raw string) string {
	ct := strings.ToLower(strings.TrimSpace(raw))
	if idx := strings.Index(ct, ";"); idx != -1 {
		ct = strings.TrimSpace(ct[:idx])
	}
	if ct == "image/jpg" {
		return "image/jpeg"
	}
	return ct
}

func avatarUploadProof(secret string, userID int64, objectID string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte("remindd:avatar-upload:v1:" + strconv.FormatInt(userID, 10) + ":" + objectID))
	return hex.EncodeToString(mac.Sum(nil))
}

func validAvatarUploadProof(secret string, userID int64, objectID, proof string) bool {
	if proof == "" {
		return false
	}
	expected := avatarUploadProof(secret, userID, objectID)
	return hmac.Equal([]byte(proof), []byte(expected))
}

// extractAvatarObjectID returns the UUIDv4 if avatarURL is a server-managed avatar path.
func extractAvatarObjectID(avatarURL string) (string, bool) {
	if !strings.HasPrefix(avatarURL, avatarURLPrefix) {
		return "", false
	}
	id := strings.TrimPrefix(avatarURL, avatarURLPrefix)
	if len(id) != 36 || uuid.Validate(id) != nil {
		return "", false
	}
	return id, true
}

func handleCreateAvatarUploadURL(r2 *media.R2Service, jwtSecret string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user, ok := middleware.UserFromContext(r.Context())
		if !ok {
			utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
			return
		}
		if r2 == nil {
			utils.WriteError(w, http.StatusServiceUnavailable, "Avatar storage is not configured", nil)
			return
		}

		var req avatarUploadURLRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			utils.WriteError(w, http.StatusBadRequest, "Validation failed", nil)
			return
		}
		contentType := normalizeAvatarContentType(req.ContentType)
		if !allowedAvatarTypes[contentType] {
			utils.WriteError(w, http.StatusBadRequest, "Only JPEG, PNG, and WebP images are supported", nil)
			return
		}
		if req.Size <= 0 || req.Size > maxAvatarBytes {
			utils.WriteError(w, http.StatusBadRequest, "Profile photo must be 5 MB or smaller", nil)
			return
		}

		upload, err := r2.CreatePresignedAvatarUpload(r.Context(), contentType)
		if err != nil {
			status := http.StatusBadRequest
			if strings.Contains(err.Error(), "not configured") {
				status = http.StatusServiceUnavailable
			}
			utils.WriteError(w, status, err.Error(), nil)
			return
		}

		utils.WriteSuccess(w, http.StatusCreated, struct {
			*media.PresignedUpload
			AvatarURL string `json:"avatarUrl"`
			Proof     string `json:"uploadProof"`
		}{
			PresignedUpload: upload,
			AvatarURL:       avatarURLPrefix + upload.ObjectID,
			Proof:           avatarUploadProof(jwtSecret, user.UserID, upload.ObjectID),
		}, "", nil)
	}
}

func handleGetAvatar(r2 *media.R2Service) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r2 == nil {
			utils.WriteError(w, http.StatusServiceUnavailable, "Avatar storage is not configured", nil)
			return
		}

		objectID := r.PathValue("objectId")
		if len(objectID) != 36 || uuid.Validate(objectID) != nil {
			utils.WriteError(w, http.StatusBadRequest, "Invalid avatar identifier", nil)
			return
		}

		download, err := r2.CreatePresignedAvatarDownload(r.Context(), objectID)
		if err != nil {
			status := http.StatusBadRequest
			if strings.Contains(err.Error(), "not configured") {
				status = http.StatusServiceUnavailable
			}
			utils.WriteError(w, status, err.Error(), nil)
			return
		}

		w.Header().Set("Cache-Control", "public, max-age=300")
		http.Redirect(w, r, download.DownloadURL, http.StatusFound)
	}
}

func handleDeleteAvatar(pool *sql.DB, r2 *media.R2Service) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		authUser, ok := middleware.UserFromContext(r.Context())
		if !ok {
			utils.WriteError(w, http.StatusUnauthorized, "Unauthorized", nil)
			return
		}

		var oldAvatar sql.NullString
		err := pool.QueryRow("SELECT avatar_url FROM users WHERE id = ? LIMIT 1", authUser.UserID).Scan(&oldAvatar)
		if errors.Is(err, sql.ErrNoRows) {
			utils.WriteError(w, http.StatusNotFound, "User not found", nil)
			return
		} else if err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to load user", nil)
			return
		}

		if _, err := pool.Exec("UPDATE users SET avatar_url = NULL WHERE id = ?", authUser.UserID); err != nil {
			utils.WriteError(w, http.StatusInternalServerError, "Failed to remove avatar", nil)
			return
		}

		if r2 != nil && oldAvatar.Valid {
			if oldID, isManaged := extractAvatarObjectID(oldAvatar.String); isManaged {
				if err := r2.DeleteAvatar(r.Context(), oldID); err != nil {
					log.Printf("[Avatar] Failed to delete old R2 avatar %s: %v", oldID, err)
				}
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

		utils.WriteSuccess(w, http.StatusOK, user, "Profile photo removed.", nil)
	}
}
