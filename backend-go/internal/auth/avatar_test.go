package auth

import (
	"bytes"
	"context"
	"database/sql"
	"database/sql/driver"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"reminder-backend-go/internal/config"
	"reminder-backend-go/internal/media"
)

type avatarTestDriver struct{}
type avatarTestConn struct{}
type avatarTestRows struct {
	cols []string
	vals []driver.Value
	done bool
}

var (
	avatarDBOnce     sync.Once
	avatarCurrentURL sql.NullString
)

func (avatarTestDriver) Open(string) (driver.Conn, error)  { return avatarTestConn{}, nil }
func (avatarTestConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("unused") }
func (avatarTestConn) Close() error                        { return nil }
func (avatarTestConn) Begin() (driver.Tx, error)           { return nil, errors.New("unused") }
func (avatarTestConn) ExecContext(_ context.Context, query string, args []driver.NamedValue) (driver.Result, error) {
	if strings.Contains(query, "SET avatar_url = NULL") {
		avatarCurrentURL = sql.NullString{}
	} else if strings.Contains(query, "SET avatar_url = ?") && len(args) > 0 {
		avatarCurrentURL = sql.NullString{String: args[0].Value.(string), Valid: true}
	}
	return driver.RowsAffected(1), nil
}
func (avatarTestConn) QueryContext(_ context.Context, query string, _ []driver.NamedValue) (driver.Rows, error) {
	if strings.HasPrefix(query, "SELECT avatar_url FROM users") {
		if avatarCurrentURL.Valid {
			return &avatarTestRows{cols: []string{"avatar_url"}, vals: []driver.Value{avatarCurrentURL.String}}, nil
		}
		return &avatarTestRows{cols: []string{"avatar_url"}, vals: []driver.Value{nil}}, nil
	}
	var av any
	if avatarCurrentURL.Valid {
		av = avatarCurrentURL.String
	}
	return &avatarTestRows{
		cols: []string{"id", "phone_number", "name", "avatar_url", "public_key"},
		vals: []driver.Value{int64(7), "+923001234567", "Shahbaz", av, "pub"},
	}, nil
}
func (r *avatarTestRows) Columns() []string { return r.cols }
func (*avatarTestRows) Close() error        { return nil }
func (r *avatarTestRows) Next(v []driver.Value) error {
	if r.done {
		return io.EOF
	}
	r.done = true
	copy(v, r.vals)
	return nil
}

func openAvatarTestDB(t *testing.T) *sql.DB {
	t.Helper()
	avatarDBOnce.Do(func() {
		sql.Register("auth-avatar-test", avatarTestDriver{})
	})
	pool, err := sql.Open("auth-avatar-test", "")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = pool.Close() })
	return pool
}

func signAvatarTestJWT(t *testing.T, secret string, userID int64) string {
	t.Helper()
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"userId":      userID,
		"phoneNumber": "+923001234567",
		"exp":         time.Now().Add(time.Hour).Unix(),
	})
	signed, err := tok.SignedString([]byte(secret))
	if err != nil {
		t.Fatal(err)
	}
	return signed
}

func TestAvatarUploadURLValidationAndAuth(t *testing.T) {
	pool := openAvatarTestDB(t)
	cfg := &config.Config{
		JWTSecret: "avatar-secret",
		R2: config.R2Config{
			Endpoint:        "http://127.0.0.1:9000",
			Bucket:          "reminder-test",
			Region:          "auto",
			AccessKeyID:     "test-key",
			SecretAccessKey: "test-secret",
		},
	}
	r2 := media.NewR2Service(cfg.R2)
	mux := http.NewServeMux()
	RegisterRoutes(mux, pool, cfg, nil, r2)

	// Missing auth -> 401
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/auth/avatar/upload-url", bytes.NewBufferString(`{"contentType":"image/jpeg","size":1024}`)))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("missing auth: got %d want 401", rec.Code)
	}

	token := signAvatarTestJWT(t, cfg.JWTSecret, 7)

	// Unsupported MIME type -> 400
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/avatar/upload-url", bytes.NewBufferString(`{"contentType":"application/pdf","size":1024}`))
	req.Header.Set("Authorization", "Bearer "+token)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("bad mime: got %d want 400", rec.Code)
	}

	// Oversized avatar -> 400
	req = httptest.NewRequest(http.MethodPost, "/api/v1/auth/avatar/upload-url", bytes.NewBufferString(`{"contentType":"image/png","size":6000000}`))
	req.Header.Set("Authorization", "Bearer "+token)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("oversized: got %d want 400", rec.Code)
	}

	// Valid image/jpg normalized -> 201 with avatarUrl + uploadProof + presigned PUT URL
	req = httptest.NewRequest(http.MethodPost, "/api/v1/auth/avatar/upload-url", bytes.NewBufferString(`{"contentType":"image/jpg","size":2048}`))
	req.Header.Set("Authorization", "Bearer "+token)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("valid upload-url: got %d want 201 body=%s", rec.Code, rec.Body.String())
	}

	var uploadResp struct {
		Success bool `json:"success"`
		Data    struct {
			ObjectID    string            `json:"objectId"`
			ObjectKey   string            `json:"objectKey"`
			UploadURL   string            `json:"uploadUrl"`
			AvatarURL   string            `json:"avatarUrl"`
			UploadProof string            `json:"uploadProof"`
			Headers     map[string]string `json:"headers"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &uploadResp); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(uploadResp.Data.ObjectKey, "avatars/") ||
		!strings.HasPrefix(uploadResp.Data.AvatarURL, avatarURLPrefix) ||
		uploadResp.Data.Headers["Content-Type"] != "image/jpeg" ||
		uploadResp.Data.UploadProof == "" {
		t.Fatalf("unexpected upload response: %+v", uploadResp)
	}

	// Profile update rejects managed avatar URL without valid proof -> 403
	avatarCurrentURL = sql.NullString{}
	req = httptest.NewRequest(http.MethodPost, "/api/v1/auth/profile", bytes.NewBufferString(`{"avatarUrl":"`+uploadResp.Data.AvatarURL+`"}`))
	req.Header.Set("Authorization", "Bearer "+token)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("missing proof: got %d want 403 body=%s", rec.Code, rec.Body.String())
	}

	// Profile update rejects file:// URI -> 400
	req = httptest.NewRequest(http.MethodPost, "/api/v1/auth/profile", bytes.NewBufferString(`{"avatarUrl":"file:///tmp/photo.jpg"}`))
	req.Header.Set("Authorization", "Bearer "+token)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("file uri: got %d want 400", rec.Code)
	}

	// Profile update with valid proof -> 200
	body, _ := json.Marshal(map[string]string{
		"avatarUrl":         uploadResp.Data.AvatarURL,
		"avatarUploadProof": uploadResp.Data.UploadProof,
	})
	req = httptest.NewRequest(http.MethodPost, "/api/v1/auth/profile", bytes.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+token)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || !avatarCurrentURL.Valid || avatarCurrentURL.String != uploadResp.Data.AvatarURL {
		t.Fatalf("valid avatar save: code=%d url=%+v body=%s", rec.Code, avatarCurrentURL, rec.Body.String())
	}

	// GET avatar redirects to presigned R2 GET URL
	req = httptest.NewRequest(http.MethodGet, "/api/v1/auth/avatar/"+uploadResp.Data.ObjectID, nil)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusFound || !strings.Contains(rec.Header().Get("Location"), "avatars/"+uploadResp.Data.ObjectID) {
		t.Fatalf("get avatar redirect: code=%d location=%q", rec.Code, rec.Header().Get("Location"))
	}

	// GET invalid UUID -> 400
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/auth/avatar/not-a-uuid", nil))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("bad avatar id: got %d want 400", rec.Code)
	}

	// Proof bound to user 7 does not work for user 8
	otherToken := signAvatarTestJWT(t, cfg.JWTSecret, 8)
	otherID := uuid.NewString()
	otherBody, _ := json.Marshal(map[string]string{
		"avatarUrl":         avatarURLPrefix + otherID,
		"avatarUploadProof": avatarUploadProof(cfg.JWTSecret, 7, otherID),
	})
	avatarCurrentURL = sql.NullString{}
	req = httptest.NewRequest(http.MethodPost, "/api/v1/auth/profile", bytes.NewReader(otherBody))
	req.Header.Set("Authorization", "Bearer "+otherToken)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("cross-user proof: got %d want 403", rec.Code)
	}
}
