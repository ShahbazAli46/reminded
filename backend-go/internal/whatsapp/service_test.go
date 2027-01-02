package whatsapp

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"reminder-backend-go/internal/config"
)

func TestServiceUnconfigured(t *testing.T) {
	svc := NewService(config.WhatsAppConfig{})
	if svc.IsReady() {
		t.Fatal("expected unconfigured service not to be ready")
	}
	status := svc.GetStatus()
	if status.Status != StatusNotConfigured || status.Configured {
		t.Fatalf("unexpected status: %+v", status)
	}
	if _, err := svc.SendOTP(context.Background(), "+923001234567", "123456"); err == nil {
		t.Fatal("expected error when sending OTP while unconfigured")
	}
}

func TestSendOTPTemplatePayloadAndAuth(t *testing.T) {
	var gotPath, gotAuth string
	var gotBody map[string]any

	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotAuth = r.Header.Get("Authorization")
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw, &gotBody)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"messages":[{"id":"wamid.12345"}]}`))
	}))
	defer mock.Close()

	svc := NewService(config.WhatsAppConfig{
		PhoneNumberID:    "998877",
		AccessToken:      "meta-secret-token",
		APIVersion:       "v22.0",
		BaseURL:          mock.URL,
		OTPTemplateName:  "otp_auth",
		OTPTemplateLang:  "en_US",
		IncludeOTPButton: true,
	})
	if !svc.IsReady() {
		t.Fatal("expected configured service to be ready")
	}

	id, err := svc.SendOTP(context.Background(), "+92 300-1234567", "654321")
	if err != nil {
		t.Fatalf("SendOTP failed: %v", err)
	}
	if id != "wamid.12345" {
		t.Fatalf("got message id %q, want wamid.12345", id)
	}
	if gotPath != "/v22.0/998877/messages" {
		t.Fatalf("got path %q", gotPath)
	}
	if gotAuth != "Bearer meta-secret-token" {
		t.Fatalf("got auth header %q", gotAuth)
	}
	if gotBody["to"] != "923001234567" || gotBody["type"] != "template" {
		t.Fatalf("unexpected payload: %+v", gotBody)
	}
	tpl := gotBody["template"].(map[string]any)
	comps := tpl["components"].([]any)
	if len(comps) != 2 {
		t.Fatalf("expected body + button components, got %d", len(comps))
	}
}

func TestSendMessageHandlesMetaError(t *testing.T) {
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"error":{"message":"Invalid OAuth access token","code":190}}`))
	}))
	defer mock.Close()

	svc := NewService(config.WhatsAppConfig{
		PhoneNumberID: "123",
		AccessToken:   "bad",
		BaseURL:       mock.URL,
	})
	_, err := svc.SendMessage(context.Background(), "+15551234567", "hello")
	if err == nil {
		t.Fatal("expected error for 401 Meta response")
	}
	status := svc.GetStatus()
	if status.LastError == nil {
		t.Fatal("expected lastError to be recorded")
	}
}

func TestWhatsAppAdminRoutes(t *testing.T) {
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"messages":[{"id":"wamid.test"}]}`))
	}))
	defer mock.Close()

	cfg := &config.Config{
		AdminAPIKey: "admin-key-123",
		WhatsApp: config.WhatsAppConfig{
			PhoneNumberID: "111",
			AccessToken:   "tok",
			BaseURL:       mock.URL,
		},
	}
	svc := NewService(cfg.WhatsApp)
	mux := http.NewServeMux()
	RegisterRoutes(mux, cfg, svc)

	// Missing key -> 401
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/whatsapp/status", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status missing key: got %d want 401", rec.Code)
	}

	// Wrong key -> 403
	req := httptest.NewRequest(http.MethodGet, "/api/v1/whatsapp/status", nil)
	req.Header.Set("x-admin-api-key", "wrong")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("status wrong key: got %d want 403", rec.Code)
	}

	// Valid key -> 200
	req = httptest.NewRequest(http.MethodGet, "/api/v1/whatsapp/status", nil)
	req.Header.Set("x-admin-api-key", "admin-key-123")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status valid key: got %d want 200", rec.Code)
	}

	// send-test validation -> 400
	req = httptest.NewRequest(http.MethodPost, "/api/v1/whatsapp/send-test", bytes.NewBufferString(`{"phoneNumber":"+15551234567"}`))
	req.Header.Set("x-admin-api-key", "admin-key-123")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("send-test invalid body: got %d want 400", rec.Code)
	}

	// send-test ok -> 200
	req = httptest.NewRequest(http.MethodPost, "/api/v1/whatsapp/send-test", bytes.NewBufferString(`{"phoneNumber":"+15551234567","message":"ping"}`))
	req.Header.Set("x-admin-api-key", "admin-key-123")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("send-test ok: got %d want 200 body=%s", rec.Code, rec.Body.String())
	}
}

func TestWhatsmeowStartsUnpairedAndDoesNotFallbackToMeta(t *testing.T) {
	svc := NewService(config.WhatsAppConfig{
		Provider:        "whatsmeow",
		SessionDBPath:   t.TempDir() + "/session.db",
		PhoneNumberID:   "meta-id",
		AccessToken:     "meta-token",
		OTPTemplateName: "meta-template",
	})
	if svc.IsReady() {
		t.Fatal("unpaired client must not be ready")
	}
	status := svc.GetStatus()
	if status.Provider != "whatsmeow" || status.Status != StatusDisconnected {
		t.Fatalf("unexpected unpaired status: %+v", status)
	}
	if _, err := svc.SendOTP(context.Background(), "923001234567", "123456"); err == nil {
		t.Fatal("unpaired provider must fail instead of sending through Meta")
	}
	svc.web.pairingCode = "secret"
	raw, err := json.Marshal(svc.GetStatus())
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(raw, []byte("secret")) {
		t.Fatal("status exposes pairing code")
	}
}

func TestPairingEndpointRequiresAdmin(t *testing.T) {
	cfg := &config.Config{AdminAPIKey: "admin-secret"}
	mux := http.NewServeMux()
	RegisterRoutes(mux, cfg, NewService(config.WhatsAppConfig{Provider: "whatsmeow"}))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/whatsapp/connect-code", bytes.NewBufferString(`{"phoneNumber":"923001234567"}`)))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("got %d, want 401", rec.Code)
	}
}

func TestWhatsmeowAutoConnectInitializesUnpairedStore(t *testing.T) {
	svc := NewService(config.WhatsAppConfig{Provider: "whatsmeow", SessionDBPath: t.TempDir() + "/auth/session.db"})
	defer svc.Close()
	svc.AutoConnect(context.Background())
	status := svc.GetStatus()
	if status.LastError != nil {
		t.Fatalf("initialization failed: %s", *status.LastError)
	}
	if svc.web.client == nil || svc.web.client.Store.ID != nil || svc.IsReady() {
		t.Fatal("fresh store must initialize without pairing or connecting")
	}
}
