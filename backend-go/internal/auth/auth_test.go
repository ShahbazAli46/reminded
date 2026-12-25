package auth

import (
	"bytes"
	"context"
	"database/sql"
	"database/sql/driver"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"reminder-backend-go/internal/config"
	"reminder-backend-go/internal/whatsapp"
)

type otpTestDriver struct{}
type otpTestConn struct{}

func (otpTestDriver) Open(string) (driver.Conn, error)  { return otpTestConn{}, nil }
func (otpTestConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("unused") }
func (otpTestConn) Close() error                        { return nil }
func (otpTestConn) Begin() (driver.Tx, error)           { return nil, errors.New("unused") }
func (otpTestConn) ExecContext(context.Context, string, []driver.NamedValue) (driver.Result, error) {
	return driver.RowsAffected(1), nil
}

var otpDriverOnce sync.Once

func TestAuthRoutesFailClosedAndSendOTP(t *testing.T) {
	otpDriverOnce.Do(func() {
		sql.Register("auth-otp-test", otpTestDriver{})
	})
	pool, err := sql.Open("auth-otp-test", "")
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()

	var waCalled bool
	mockWA := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		waCalled = true
		_, _ = w.Write([]byte(`{"messages":[{"id":"wamid.otp"}]}`))
	}))
	defer mockWA.Close()

	cfg := &config.Config{
		NodeEnv:   "development",
		JWTSecret: "auth-secret",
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

	// Valid send-otp stores OTP and calls Meta Cloud API mock.
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/auth/send-otp", bytes.NewBufferString(`{"phoneNumber":"+923001234567"}`)))
	if rec.Code != http.StatusOK {
		t.Fatalf("send-otp: got %d want 200 body=%s", rec.Code, rec.Body.String())
	}
	if !waCalled {
		t.Fatal("expected WhatsApp Cloud API mock to be called")
	}
	var resp struct {
		Data struct {
			WhatsAppSent bool   `json:"whatsappSent"`
			DevCode      string `json:"devCode"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if !resp.Data.WhatsAppSent || len(resp.Data.DevCode) != 6 {
		t.Fatalf("unexpected send-otp response: %+v", resp)
	}
}
