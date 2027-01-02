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
	"sync/atomic"
	"testing"
	"time"

	"reminder-backend-go/internal/config"
	"reminder-backend-go/internal/whatsapp"
)

type fakeOTPRow struct {
	id             int64
	phone          string
	codeHash       string
	sessionID      string
	idempotencyKey string
	expiresAt      time.Time
	createdAt      time.Time
	verified       int
	attempts       int
}

type fakeOTPState struct {
	mu       sync.Mutex
	nextID   int64
	otps     []*fakeOTPRow
	locksHit int
	userID   int64
}

var otpState = &fakeOTPState{nextID: 1, userID: 99}

func resetOTPState() {
	otpState.mu.Lock()
	defer otpState.mu.Unlock()
	otpState.nextID = 1
	otpState.otps = nil
	otpState.locksHit = 0
}

type otpTestDriver struct{}
type otpTestConn struct{}
type otpTestTx struct{}
type otpTestRows struct {
	cols []string
	vals []driver.Value
	done bool
}

func (otpTestDriver) Open(string) (driver.Conn, error)  { return otpTestConn{}, nil }
func (otpTestConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("unused") }
func (otpTestConn) Close() error                        { return nil }
func (otpTestConn) Begin() (driver.Tx, error)           { return otpTestTx{}, nil }
func (otpTestTx) Commit() error                         { return nil }
func (otpTestTx) Rollback() error                       { return nil }

func (otpTestConn) ExecContext(_ context.Context, query string, args []driver.NamedValue) (driver.Result, error) {
	otpState.mu.Lock()
	defer otpState.mu.Unlock()

	switch {
	case strings.Contains(query, "INSERT INTO sync_phone_locks"):
		otpState.locksHit++
		return driver.RowsAffected(1), nil
	case strings.Contains(query, "UPDATE otps SET verified = 1 WHERE phone_number = ?"):
		phone := args[0].Value.(string)
		var count int64
		for _, row := range otpState.otps {
			if row.phone == phone && row.verified == 0 {
				row.verified = 1
				count++
			}
		}
		return driver.RowsAffected(count), nil
	case strings.Contains(query, "INSERT INTO otps"):
		idem := ""
		if args[3].Value != nil {
			idem = args[3].Value.(string)
		}
		otpState.otps = append(otpState.otps, &fakeOTPRow{
			id:             otpState.nextID,
			phone:          args[0].Value.(string),
			codeHash:       args[1].Value.(string),
			sessionID:      args[2].Value.(string),
			idempotencyKey: idem,
			expiresAt:      args[4].Value.(time.Time),
			createdAt:      time.Now(),
		})
		otpState.nextID++
		return driver.RowsAffected(1), nil
	case strings.Contains(query, "UPDATE otps SET attempts = attempts + 1 WHERE id = ?"):
		id := args[0].Value.(int64)
		for _, row := range otpState.otps {
			if row.id == id {
				row.attempts++
				return driver.RowsAffected(1), nil
			}
		}
		return driver.RowsAffected(0), nil
	case strings.Contains(query, "UPDATE otps SET verified = 1 WHERE id = ? AND verified = 0"):
		id := args[0].Value.(int64)
		for _, row := range otpState.otps {
			if row.id == id && row.verified == 0 {
				row.verified = 1
				return driver.RowsAffected(1), nil
			}
		}
		return driver.RowsAffected(0), nil
	case strings.Contains(query, "UPDATE otps SET verified = 1 WHERE id = ?"):
		id := args[0].Value.(int64)
		for _, row := range otpState.otps {
			if row.id == id {
				row.verified = 1
				return driver.RowsAffected(1), nil
			}
		}
		return driver.RowsAffected(0), nil
	case strings.Contains(query, "INSERT INTO users"):
		return driver.RowsAffected(1), nil
	default:
		return driver.RowsAffected(1), nil
	}
}

func (otpTestConn) QueryContext(_ context.Context, query string, args []driver.NamedValue) (driver.Rows, error) {
	otpState.mu.Lock()
	defer otpState.mu.Unlock()
	now := time.Now()

	switch {
	case strings.Contains(query, "FROM sync_phone_locks") && strings.Contains(query, "FOR UPDATE"):
		return &otpTestRows{cols: []string{"phone_number"}, vals: []driver.Value{args[0].Value.(string)}}, nil

	case strings.Contains(query, "SELECT session_id, expires_at FROM otps"):
		phone, idem := args[0].Value.(string), args[1].Value.(string)
		for i := len(otpState.otps) - 1; i >= 0; i-- {
			r := otpState.otps[i]
			if r.phone == phone && r.idempotencyKey == idem && r.verified == 0 && r.expiresAt.After(now) {
				return &otpTestRows{cols: []string{"session_id", "expires_at"}, vals: []driver.Value{r.sessionID, r.expiresAt}}, nil
			}
		}
		return &otpTestRows{cols: []string{"session_id", "expires_at"}, done: true}, nil

	case strings.Contains(query, "SELECT session_id, created_at FROM otps"):
		phone := args[0].Value.(string)
		cutoff := now.Add(-5 * time.Minute)
		for i := len(otpState.otps) - 1; i >= 0; i-- {
			r := otpState.otps[i]
			if r.phone == phone && r.verified == 0 && r.createdAt.After(cutoff) {
				return &otpTestRows{cols: []string{"session_id", "created_at"}, vals: []driver.Value{r.sessionID, r.createdAt}}, nil
			}
		}
		return &otpTestRows{cols: []string{"session_id", "created_at"}, done: true}, nil

	case strings.Contains(query, "SELECT COUNT(*) FROM otps WHERE phone_number = ?"):
		phone := args[0].Value.(string)
		cutoff := now.Add(-24 * time.Hour)
		var count int64
		for _, r := range otpState.otps {
			if r.phone == phone && r.createdAt.After(cutoff) {
				count++
			}
		}
		return &otpTestRows{cols: []string{"count"}, vals: []driver.Value{count}}, nil

	case strings.Contains(query, "SELECT COUNT(*) FROM otps WHERE created_at > NOW() - INTERVAL 1 HOUR"):
		cutoff := now.Add(-time.Hour)
		var count int64
		for _, r := range otpState.otps {
			if r.createdAt.After(cutoff) {
				count++
			}
		}
		return &otpTestRows{cols: []string{"count"}, vals: []driver.Value{count}}, nil

	case strings.Contains(query, "SELECT id, otp_code, attempts FROM otps") && strings.Contains(query, "session_id = ?"):
		sid, phone := args[0].Value.(string), args[1].Value.(string)
		for i := len(otpState.otps) - 1; i >= 0; i-- {
			r := otpState.otps[i]
			if r.sessionID == sid && r.phone == phone && r.verified == 0 && r.expiresAt.After(now) {
				return &otpTestRows{cols: []string{"id", "otp_code", "attempts"}, vals: []driver.Value{r.id, r.codeHash, int64(r.attempts)}}, nil
			}
		}
		return &otpTestRows{cols: []string{"id", "otp_code", "attempts"}, done: true}, nil

	case strings.Contains(query, "SELECT id, otp_code, attempts FROM otps"):
		phone := args[0].Value.(string)
		for i := len(otpState.otps) - 1; i >= 0; i-- {
			r := otpState.otps[i]
			if r.phone == phone && r.verified == 0 && r.expiresAt.After(now) {
				return &otpTestRows{cols: []string{"id", "otp_code", "attempts"}, vals: []driver.Value{r.id, r.codeHash, int64(r.attempts)}}, nil
			}
		}
		return &otpTestRows{cols: []string{"id", "otp_code", "attempts"}, done: true}, nil

	case strings.Contains(query, "FROM users WHERE phone_number = ?"):
		return &otpTestRows{
			cols: []string{"id", "phone_number", "name", "avatar_url", "public_key"},
			vals: []driver.Value{otpState.userID, args[0].Value.(string), "Shahbaz", nil, "test-public-key-12345"},
		}, nil

	default:
		return &otpTestRows{cols: []string{}, done: true}, nil
	}
}

func (r *otpTestRows) Columns() []string { return r.cols }
func (*otpTestRows) Close() error        { return nil }
func (r *otpTestRows) Next(v []driver.Value) error {
	if r.done {
		return io.EOF
	}
	r.done = true
	copy(v, r.vals)
	return nil
}

var otpDriverOnce sync.Once

func openOTPTestDB(t *testing.T) *sql.DB {
	t.Helper()
	otpDriverOnce.Do(func() {
		sql.Register("auth-otp-test", otpTestDriver{})
	})
	pool, err := sql.Open("auth-otp-test", "")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = pool.Close() })
	return pool
}

func TestAuthRoutesFailClosedAndSendOTP(t *testing.T) {
	resetOTPState()
	pool := openOTPTestDB(t)

	var waCalls atomic.Int64
	mockWA := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		waCalls.Add(1)
		_, _ = w.Write([]byte(`{"messages":[{"id":"wamid.otp"}]}`))
	}))
	defer mockWA.Close()

	cfg := &config.Config{
		NodeEnv:              "development",
		JWTSecret:            "auth-secret",
		OTPMaxPerPhoneDaily:  5,
		OTPGlobalHourlyLimit: 100,
		WhatsApp: config.WhatsAppConfig{
			PhoneNumberID:   "12345",
			AccessToken:     "tok",
			BaseURL:         mockWA.URL,
			OTPTemplateName: "otp_login",
		},
	}
	waSvc := whatsapp.NewService(cfg.WhatsApp)
	mux := http.NewServeMux()
	RegisterRoutes(mux, pool, cfg, waSvc)

	// Protected routes must fail closed without Bearer token.
	for _, tc := range []struct{ method, path string }{
		{http.MethodGet, "/api/v1/auth/me"},
		{http.MethodPost, "/api/v1/auth/profile"},
		{http.MethodPost, "/api/v1/auth/fcm-token"},
		{http.MethodDelete, "/api/v1/auth/account"},
	} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(tc.method, tc.path, nil))
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("%s %s: got %d want 401", tc.method, tc.path, rec.Code)
		}
	}

	// Short phone number rejected.
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/auth/send-otp", bytes.NewBufferString(`{"phoneNumber":"123"}`)))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("short phone: got %d want 400", rec.Code)
	}

	// Valid send-otp acquires lock, hashes OTP, returns otpSessionId, calls Meta mock once.
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/send-otp", bytes.NewBufferString(`{"phoneNumber":"+923001234567"}`))
	req.Header.Set("Idempotency-Key", "idem-key-1")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("send-otp: got %d want 200 body=%s", rec.Code, rec.Body.String())
	}
	var resp struct {
		Data struct {
			OTPSessionID string `json:"otpSessionId"`
			AlreadySent  bool   `json:"alreadySent"`
			WhatsAppSent bool   `json:"whatsappSent"`
			DevCode      string `json:"devCode"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if waCalls.Load() != 1 || !resp.Data.WhatsAppSent || resp.Data.AlreadySent || resp.Data.OTPSessionID == "" || len(resp.Data.DevCode) != 6 {
		t.Fatalf("unexpected send-otp response: %+v waCalls=%d", resp, waCalls.Load())
	}
	otpState.mu.Lock()
	if otpState.locksHit == 0 || otpState.otps[0].codeHash == resp.Data.DevCode || len(otpState.otps[0].codeHash) != 64 {
		otpState.mu.Unlock()
		t.Fatalf("expected locked tx and 64-char HMAC hash, not plaintext OTP")
	}
	otpState.mu.Unlock()

	// Replay with same Idempotency-Key returns same otpSessionId WITHOUT calling Meta again.
	req = httptest.NewRequest(http.MethodPost, "/api/v1/auth/send-otp", bytes.NewBufferString(`{"phoneNumber":"+923001234567"}`))
	req.Header.Set("Idempotency-Key", "idem-key-1")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("idempotent replay: got %d want 200 body=%s", rec.Code, rec.Body.String())
	}
	var replayResp struct {
		Data struct {
			OTPSessionID string `json:"otpSessionId"`
			AlreadySent  bool   `json:"alreadySent"`
		} `json:"data"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &replayResp)
	if replayResp.Data.OTPSessionID != resp.Data.OTPSessionID || !replayResp.Data.AlreadySent || waCalls.Load() != 1 {
		t.Fatalf("idempotent replay did not reuse session without calling Meta: %+v waCalls=%d", replayResp, waCalls.Load())
	}
}

func TestOTPProductionCapsCooldownAndOneTimeVerify(t *testing.T) {
	resetOTPState()
	pool := openOTPTestDB(t)

	var waCalls atomic.Int64
	mockWA := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		waCalls.Add(1)
		_, _ = w.Write([]byte(`{"messages":[{"id":"wamid.otp"}]}`))
	}))
	defer mockWA.Close()

	cfg := &config.Config{
		NodeEnv:              "production",
		JWTSecret:            "prod-secret",
		OTPMaxPerPhoneDaily:  2,
		OTPGlobalHourlyLimit: 100,
		WhatsApp: config.WhatsAppConfig{
			PhoneNumberID:   "12345",
			AccessToken:     "tok",
			BaseURL:         mockWA.URL,
			OTPTemplateName: "otp_login",
		},
	}
	waSvc := whatsapp.NewService(cfg.WhatsApp)
	mux := http.NewServeMux()
	RegisterRoutes(mux, pool, cfg, waSvc)

	// First production send succeeds.
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/send-otp", bytes.NewBufferString(`{"phoneNumber":"+923001112222"}`))
	req.RemoteAddr = "198.51.100.1:1000"
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || waCalls.Load() != 1 {
		t.Fatalf("first prod send: code=%d waCalls=%d body=%s", rec.Code, waCalls.Load(), rec.Body.String())
	}
	var firstResp struct {
		Data struct {
			OTPSessionID string `json:"otpSessionId"`
			DevCode      string `json:"devCode"`
		} `json:"data"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &firstResp)
	if firstResp.Data.DevCode != "" {
		t.Fatal("devCode must not be exposed in production")
	}

	// Second request within 5 min cooldown returns 429 with existing otpSessionId and does NOT call Meta.
	req = httptest.NewRequest(http.MethodPost, "/api/v1/auth/send-otp", bytes.NewBufferString(`{"phoneNumber":"+923001112222"}`))
	req.RemoteAddr = "198.51.100.1:1001"
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusTooManyRequests || waCalls.Load() != 1 {
		t.Fatalf("cooldown send: code=%d waCalls=%d body=%s", rec.Code, waCalls.Load(), rec.Body.String())
	}

	// Set a known hashed OTP to test strict (otpSessionId, otpCode) one-time verification.
	otpState.mu.Lock()
	otpState.otps[0].codeHash = hashOTP(cfg.JWTSecret, "+923001112222", "654321")
	otpState.mu.Unlock()

	// Wrong session ID fails.
	body, _ := json.Marshal(map[string]string{
		"phoneNumber":  "+923001112222",
		"otpCode":      "654321",
		"otpSessionId": "wrong-session-id",
		"publicKey":    "test-public-key-12345",
	})
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/auth/verify-otp", bytes.NewReader(body)))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("wrong session verify: got %d want 400", rec.Code)
	}

	// Valid session + code succeeds once.
	body, _ = json.Marshal(map[string]string{
		"phoneNumber":  "+923001112222",
		"otpCode":      "654321",
		"otpSessionId": firstResp.Data.OTPSessionID,
		"publicKey":    "test-public-key-12345",
	})
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/auth/verify-otp", bytes.NewReader(body)))
	if rec.Code != http.StatusOK {
		t.Fatalf("valid verify: got %d want 200 body=%s", rec.Code, rec.Body.String())
	}

	// Reusing the same OTP fails (strict one-time use).
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/auth/verify-otp", bytes.NewReader(body)))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("reused otp verify: got %d want 400", rec.Code)
	}

	// Daily cap blocks new send once 2 rows exist in last 24h.
	otpState.mu.Lock()
	otpState.otps = append(otpState.otps, &fakeOTPRow{
		id:        2,
		phone:     "+923001112222",
		codeHash:  "oldhash",
		sessionID: "old-sid",
		expiresAt: time.Now().Add(-time.Hour),
		createdAt: time.Now().Add(-time.Hour),
		verified:  1,
	})
	otpState.mu.Unlock()
	req = httptest.NewRequest(http.MethodPost, "/api/v1/auth/send-otp", bytes.NewBufferString(`{"phoneNumber":"+923001112222"}`))
	req.RemoteAddr = "198.51.100.1:1002"
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusTooManyRequests || waCalls.Load() != 1 {
		t.Fatalf("daily cap: code=%d waCalls=%d body=%s", rec.Code, waCalls.Load(), rec.Body.String())
	}

	// Per-IP burst limit (burst=3) rejects 4th quick request with 429.
	ipReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/send-otp", bytes.NewBufferString(`{"phoneNumber":"+923001112222"}`))
	ipReq.RemoteAddr = "198.51.100.1:1003"
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, ipReq)
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("ip rate limit: got %d want 429", rec.Code)
	}
}

func TestUnpairedWhatsmeowRejectsOTPBeforeDatabase(t *testing.T) {
	cfg := &config.Config{NodeEnv: "production", WhatsApp: config.WhatsAppConfig{Provider: "whatsmeow"}}
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/send-otp", strings.NewReader(`{"phoneNumber":"923001234567"}`))
	rec := httptest.NewRecorder()
	handleSendOTP(nil, cfg, whatsapp.NewService(cfg.WhatsApp))(rec, req)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("unpaired provider returned %d", rec.Code)
	}
}
