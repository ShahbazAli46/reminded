package middleware

import (
	"context"
	"crypto/subtle"
	"errors"
	"net/http"
	"strings"

	"github.com/golang-jwt/jwt/v5"
	"reminder-backend-go/internal/utils"
)

type contextKey string

const userContextKey contextKey = "authenticatedUser"

type AuthenticatedUser struct {
	UserID      int64  `json:"userId"`
	PhoneNumber string `json:"phoneNumber"`
}

type jwtClaims struct {
	UserID      int64  `json:"userId"`
	PhoneNumber string `json:"phoneNumber"`
	jwt.RegisteredClaims
}

// UserFromContext retrieves the authenticated user injected by RequireUserAuth.
func UserFromContext(ctx context.Context) (AuthenticatedUser, bool) {
	user, ok := ctx.Value(userContextKey).(AuthenticatedUser)
	return user, ok
}

// AuthenticateBearerToken validates a raw JWT string and returns the authenticated user.
func AuthenticateBearerToken(tokenStr, jwtSecret string) (AuthenticatedUser, error) {
	if tokenStr == "" {
		return AuthenticatedUser{}, errors.New("missing token")
	}

	claims := &jwtClaims{}
	token, err := jwt.ParseWithClaims(tokenStr, claims, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, errors.New("unexpected signing method")
		}
		return []byte(jwtSecret), nil
	})
	if err != nil || !token.Valid || claims.UserID == 0 {
		return AuthenticatedUser{}, errors.New("invalid or expired token")
	}

	return AuthenticatedUser{
		UserID:      claims.UserID,
		PhoneNumber: claims.PhoneNumber,
	}, nil
}

// RequireUserAuth enforces fail-closed JWT Bearer authentication and per-user rate limiting.
func RequireUserAuth(jwtSecret string) func(http.Handler) http.Handler {
	userLimiter := RateLimitByUserOrIP(120, 40)
	return func(next http.Handler) http.Handler {
		limited := userLimiter(next)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			authHeader := r.Header.Get("Authorization")
			if !strings.HasPrefix(authHeader, "Bearer ") {
				utils.WriteError(w, http.StatusUnauthorized, "Unauthorized: Missing or invalid Bearer token", nil)
				return
			}

			tokenStr := strings.TrimSpace(strings.TrimPrefix(authHeader, "Bearer "))
			user, err := AuthenticateBearerToken(tokenStr, jwtSecret)
			if err != nil {
				utils.WriteError(w, http.StatusUnauthorized, "Unauthorized: Session token has expired or is invalid", nil)
				return
			}

			ctx := context.WithValue(r.Context(), userContextKey, user)
			limited.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// RequireAdminAuth enforces constant-time admin API key verification.
func RequireAdminAuth(adminAPIKey string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			raw := r.Header.Get("x-admin-api-key")
			if raw == "" {
				raw = r.Header.Get("Authorization")
			}
			if raw == "" {
				utils.WriteError(w, http.StatusUnauthorized, "Unauthorized: Missing Admin API Key (x-admin-api-key header required)", nil)
				return
			}

			token := strings.TrimPrefix(raw, "Bearer ")
			if len(token) != len(adminAPIKey) || subtle.ConstantTimeCompare([]byte(token), []byte(adminAPIKey)) != 1 {
				utils.WriteError(w, http.StatusForbidden, "Forbidden: Invalid Admin API Key", nil)
				return
			}

			next.ServeHTTP(w, r)
		})
	}
}

// CORS applies origin allowlist headers and handles preflight OPTIONS requests.
func CORS(allowedOrigins []string) func(http.Handler) http.Handler {
	allowAll := len(allowedOrigins) == 1 && allowedOrigins[0] == "*"
	allowedSet := make(map[string]struct{}, len(allowedOrigins))
	for _, o := range allowedOrigins {
		allowedSet[o] = struct{}{}
	}

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			origin := r.Header.Get("Origin")
			if allowAll {
				w.Header().Set("Access-Control-Allow-Origin", "*")
			} else if origin != "" {
				if _, ok := allowedSet[origin]; ok {
					w.Header().Set("Access-Control-Allow-Origin", origin)
					w.Header().Set("Vary", "Origin")
				}
			}

			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, x-admin-api-key, x-maintenance-bypass")

			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}

			next.ServeHTTP(w, r)
		})
	}
}
