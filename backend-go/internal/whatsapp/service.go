package whatsapp

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"reminder-backend-go/internal/config"
)

type Status string

const (
	StatusNotConfigured    Status = "not_configured"
	StatusReady            Status = "ready"
	StatusDisconnected     Status = "disconnected"
	StatusInitializing     Status = "initializing"
	StatusPairingCodeReady Status = "pairing_code_ready"
	StatusAuthenticated    Status = "authenticated"
	StatusAuthFailure      Status = "auth_failure"
)

type StatusInfo struct {
	Provider       string  `json:"provider"`
	ConnectedPhone *string `json:"connectedPhone,omitempty"`
	PairingCode    *string `json:"pairingCode,omitempty"`
	Status         Status  `json:"status"`
	Configured     bool    `json:"configured"`
	PhoneNumberID  string  `json:"phoneNumberId,omitempty"`
	APIVersion     string  `json:"apiVersion"`
	OTPTemplate    string  `json:"otpTemplate,omitempty"`
	LastError      *string `json:"lastError"`
}

var nonDigitsRegex = regexp.MustCompile(`[^\d]`)

// Service sends WhatsApp messages and OTP templates via Meta's official WhatsApp Cloud API.
type Service struct {
	web        *webService
	cfg        config.WhatsAppConfig
	httpClient *http.Client

	mu        sync.Mutex
	lastError string
}

func NewService(cfg config.WhatsAppConfig) *Service {
	if cfg.Provider == "" {
		cfg.Provider = "meta"
	}
	if cfg.Provider == "whatsmeow" {
		return &Service{cfg: cfg, web: newWebService(cfg.SessionDBPath)}
	}
	if cfg.APIVersion == "" {
		cfg.APIVersion = "v22.0"
	}
	if cfg.BaseURL == "" {
		cfg.BaseURL = "https://graph.facebook.com"
	}
	if cfg.OTPTemplateLang == "" {
		cfg.OTPTemplateLang = "en_US"
	}
	cfg.BaseURL = strings.TrimRight(cfg.BaseURL, "/")

	return &Service{
		cfg: cfg,
		httpClient: &http.Client{
			Timeout: 10 * time.Second,
		},
	}
}

func (s *Service) IsReady() bool {
	if s.web != nil {
		return s.web.IsReady()
	}
	return s.cfg.PhoneNumberID != "" && s.cfg.AccessToken != ""
}

func (s *Service) GetStatus() StatusInfo {
	if s.web != nil {
		return s.web.GetStatus()
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	configured := s.IsReady()
	status := StatusNotConfigured
	if configured {
		status = StatusReady
	}

	var lastErr *string
	if s.lastError != "" {
		e := s.lastError
		lastErr = &e
	}

	return StatusInfo{
		Provider:      "meta",
		Status:        status,
		Configured:    configured,
		PhoneNumberID: s.cfg.PhoneNumberID,
		APIVersion:    s.cfg.APIVersion,
		OTPTemplate:   s.cfg.OTPTemplateName,
		LastError:     lastErr,
	}
}

func sanitizeDigits(phoneNumber string) string {
	return nonDigitsRegex.ReplaceAllString(phoneNumber, "")
}

// SendOTP sends a verification code using Meta's approved authentication template when configured,
// or falls back to a plain text message if no template name is set.
func (s *Service) SendOTP(ctx context.Context, phoneNumber, otpCode string) (string, error) {
	if s.web != nil || s.cfg.OTPTemplateName == "" {
		msg := fmt.Sprintf("Your Reminder++ verification code is: %s\n\nThis code expires in 5 minutes.", otpCode)
		return s.SendMessage(ctx, phoneNumber, msg)
	}

	digits := sanitizeDigits(phoneNumber)
	if len(digits) < 7 || len(digits) > 15 {
		return "", errors.New("Invalid recipient phone number.")
	}

	components := []map[string]any{
		{
			"type": "body",
			"parameters": []map[string]any{
				{"type": "text", "text": otpCode},
			},
		},
	}
	if s.cfg.IncludeOTPButton {
		components = append(components, map[string]any{
			"type":     "button",
			"sub_type": "url",
			"index":    "0",
			"parameters": []map[string]any{
				{"type": "text", "text": otpCode},
			},
		})
	}

	payload := map[string]any{
		"messaging_product": "whatsapp",
		"to":                digits,
		"type":              "template",
		"template": map[string]any{
			"name":       s.cfg.OTPTemplateName,
			"language":   map[string]string{"code": s.cfg.OTPTemplateLang},
			"components": components,
		},
	}
	return s.sendPayload(ctx, payload)
}

// SendMessage sends a plain text WhatsApp message via Meta Cloud API.
func (s *Service) SendMessage(ctx context.Context, phoneNumber, text string) (string, error) {
	digits := sanitizeDigits(phoneNumber)
	if len(digits) < 7 || len(digits) > 15 {
		return "", errors.New("Invalid recipient phone number.")
	}
	if strings.TrimSpace(text) == "" {
		return "", errors.New("Message text is required.")
	}

	if s.web != nil {
		return s.web.SendMessage(ctx, digits, text)
	}

	payload := map[string]any{
		"messaging_product": "whatsapp",
		"to":                digits,
		"type":              "text",
		"text": map[string]any{
			"preview_url": false,
			"body":        text,
		},
	}
	return s.sendPayload(ctx, payload)
}

func (s *Service) sendPayload(ctx context.Context, payload map[string]any) (string, error) {
	if !s.IsReady() {
		return "", errors.New("WhatsApp Cloud API is not configured (WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN required)")
	}

	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return "", fmt.Errorf("encode whatsapp payload: %w", err)
	}

	endpoint := fmt.Sprintf("%s/%s/%s/messages", s.cfg.BaseURL, s.cfg.APIVersion, s.cfg.PhoneNumberID)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(bodyBytes))
	if err != nil {
		return "", fmt.Errorf("build whatsapp request: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+s.cfg.AccessToken)
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		s.setLastError(err.Error())
		return "", fmt.Errorf("whatsapp api request failed: %w", err)
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return "", fmt.Errorf("read whatsapp response: %w", err)
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var metaErr struct {
			Error struct {
				Message string `json:"message"`
				Code    int    `json:"code"`
			} `json:"error"`
		}
		errMsg := fmt.Sprintf("whatsapp api rejected request (%d)", resp.StatusCode)
		if json.Unmarshal(respBody, &metaErr) == nil && metaErr.Error.Message != "" {
			errMsg = fmt.Sprintf("whatsapp api error (%d/%d): %s", resp.StatusCode, metaErr.Error.Code, metaErr.Error.Message)
		}
		s.setLastError(errMsg)
		return "", errors.New(errMsg)
	}

	var parsed struct {
		Messages []struct {
			ID string `json:"id"`
		} `json:"messages"`
	}
	if err := json.Unmarshal(respBody, &parsed); err != nil {
		return "", fmt.Errorf("decode whatsapp response: %w", err)
	}

	s.setLastError("")
	if len(parsed.Messages) > 0 {
		return parsed.Messages[0].ID, nil
	}
	return "", nil
}

func (s *Service) setLastError(msg string) {
	s.mu.Lock()
	s.lastError = msg
	s.mu.Unlock()
}

// AutoConnect reconnects a saved Whatsmeow session without starting a new pairing flow.
func (s *Service) AutoConnect(ctx context.Context) {
	if s.web != nil {
		s.web.AutoConnect(ctx)
	}
}

func (s *Service) ConnectWithPairingCode(ctx context.Context, phoneNumber string) (string, Status, error) {
	if s.web == nil {
		return "", StatusNotConfigured, errors.New("pairing is only available with WHATSAPP_PROVIDER=whatsmeow")
	}
	return s.web.ConnectWithPairingCode(ctx, phoneNumber)
}

// Close disconnects without logging out, preserving the stored session.
func (s *Service) Close() {
	if s.web == nil {
		return
	}
	s.web.opMu.Lock()
	defer s.web.opMu.Unlock()
	s.web.mu.Lock()
	client, container := s.web.client, s.web.container
	s.web.mu.Unlock()
	if client != nil {
		client.Disconnect()
	}
	if container != nil {
		_ = container.Close()
	}
}
