package whatsapp

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"sync"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/store/sqlstore"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	waLog "go.mau.fi/whatsmeow/util/log"
	"google.golang.org/protobuf/proto"
	_ "modernc.org/sqlite"
)

type Status string

const (
	StatusDisconnected     Status = "disconnected"
	StatusInitializing     Status = "initializing"
	StatusPairingCodeReady Status = "pairing_code_ready"
	StatusAuthenticated    Status = "authenticated"
	StatusReady            Status = "ready"
	StatusAuthFailure      Status = "auth_failure"
)

type StatusInfo struct {
	Status         Status  `json:"status"`
	ConnectedPhone *string `json:"connectedPhone"`
	PairingCode    *string `json:"pairingCode"`
	LastError      *string `json:"lastError"`
}

var nonDigitsRegex = regexp.MustCompile(`[^\d]`)

type Service struct {
	mu             sync.Mutex
	client         *whatsmeow.Client
	container      *sqlstore.Container
	dbPath         string
	status         Status
	connectedPhone string
	pairingCode    string
	lastError      string
}

func NewService(dbPath string) *Service {
	if dbPath == "" {
		dbPath = filepath.Join(".", ".wwebjs_auth", "whatsmeow.db")
	}
	return &Service{
		dbPath: dbPath,
		status: StatusDisconnected,
	}
}

func (s *Service) GetStatus() StatusInfo {
	s.mu.Lock()
	defer s.mu.Unlock()

	var phone, code, lastErr *string
	if s.connectedPhone != "" {
		p := s.connectedPhone
		phone = &p
	}
	if s.pairingCode != "" {
		c := s.pairingCode
		code = &c
	}
	if s.lastError != "" {
		e := s.lastError
		lastErr = &e
	}

	return StatusInfo{
		Status:         s.status,
		ConnectedPhone: phone,
		PairingCode:    code,
		LastError:      lastErr,
	}
}

func (s *Service) IsReady() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.status == StatusReady && s.client != nil && s.client.IsConnected()
}

func sanitizeDigits(phoneNumber string) string {
	return nonDigitsRegex.ReplaceAllString(phoneNumber, "")
}

func (s *Service) ensureClientLocked(ctx context.Context) (*whatsmeow.Client, error) {
	if s.client != nil {
		return s.client, nil
	}

	if err := os.MkdirAll(filepath.Dir(s.dbPath), 0o755); err != nil {
		return nil, fmt.Errorf("create whatsapp store dir: %w", err)
	}

	dsn := fmt.Sprintf("file:%s?_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)", s.dbPath)
	container, err := sqlstore.New(ctx, "sqlite", dsn, waLog.Noop)
	if err != nil {
		return nil, fmt.Errorf("open whatsapp sqlite store: %w", err)
	}

	deviceStore, err := container.GetFirstDevice(ctx)
	if err != nil {
		_ = container.Close()
		return nil, fmt.Errorf("get whatsapp device store: %w", err)
	}

	client := whatsmeow.NewClient(deviceStore, waLog.Noop)
	client.AddEventHandler(s.handleEvent)

	s.container = container
	s.client = client
	return client, nil
}

func (s *Service) handleEvent(evt any) {
	switch e := evt.(type) {
	case *events.Connected:
		s.mu.Lock()
		s.status = StatusReady
		s.pairingCode = ""
		s.lastError = ""
		if s.client != nil && s.client.Store.ID != nil {
			s.connectedPhone = s.client.Store.ID.User
		}
		phone := s.connectedPhone
		s.mu.Unlock()
		log.Printf("[WhatsApp] Ready as %s", phone)
	case *events.PairSuccess:
		s.mu.Lock()
		s.status = StatusAuthenticated
		s.pairingCode = ""
		s.lastError = ""
		s.connectedPhone = e.ID.User
		s.mu.Unlock()
		log.Printf("[WhatsApp] Paired as %s", e.ID.User)
	case *events.LoggedOut:
		s.mu.Lock()
		s.status = StatusDisconnected
		s.connectedPhone = ""
		s.pairingCode = ""
		s.lastError = e.Reason.String()
		s.mu.Unlock()
		log.Printf("[WhatsApp] Logged out: %s", e.Reason.String())
	case *events.Disconnected:
		s.mu.Lock()
		if s.status == StatusReady || s.status == StatusAuthenticated {
			s.status = StatusDisconnected
		}
		s.lastError = "Disconnected"
		s.mu.Unlock()
		log.Println("[WhatsApp] Disconnected")
	}
}

// AutoConnect reconnects automatically on startup if an existing session is stored.
func (s *Service) AutoConnect(ctx context.Context) {
	s.mu.Lock()
	client, err := s.ensureClientLocked(ctx)
	if err != nil {
		s.lastError = err.Error()
		s.mu.Unlock()
		log.Printf("[WhatsApp] Auto-connect init error: %v", err)
		return
	}
	hasSession := client.Store.ID != nil
	s.mu.Unlock()

	if !hasSession {
		return
	}

	s.mu.Lock()
	s.status = StatusInitializing
	s.mu.Unlock()

	if err := client.Connect(); err != nil {
		s.mu.Lock()
		s.status = StatusDisconnected
		s.lastError = err.Error()
		s.mu.Unlock()
		log.Printf("[WhatsApp] Auto-connect failed: %v", err)
	}
}

// ConnectWithPairingCode connects WhatsApp using an 8-character pairing code.
func (s *Service) ConnectWithPairingCode(ctx context.Context, phoneNumber string) (string, Status, error) {
	digits := sanitizeDigits(phoneNumber)
	if len(digits) < 7 || len(digits) > 15 {
		return "", StatusDisconnected, errors.New("Invalid phone number. Include country code digits only (e.g., 923001234567).")
	}

	s.mu.Lock()
	if s.status == StatusReady && s.client != nil && s.client.IsConnected() {
		s.mu.Unlock()
		return "", StatusReady, nil
	}
	s.status = StatusInitializing
	s.lastError = ""
	s.pairingCode = ""
	client, err := s.ensureClientLocked(ctx)
	s.mu.Unlock()
	if err != nil {
		s.mu.Lock()
		s.status = StatusDisconnected
		s.lastError = err.Error()
		s.mu.Unlock()
		return "", StatusDisconnected, err
	}

	if !client.IsConnected() {
		if err := client.Connect(); err != nil {
			s.mu.Lock()
			s.status = StatusDisconnected
			s.lastError = err.Error()
			s.mu.Unlock()
			return "", StatusDisconnected, err
		}
	}

	if client.Store.ID != nil {
		s.mu.Lock()
		s.status = StatusReady
		s.connectedPhone = client.Store.ID.User
		s.mu.Unlock()
		return "", StatusReady, nil
	}

	code, err := client.PairPhone(ctx, digits, true, whatsmeow.PairClientChrome, "Chrome (Linux)")
	if err != nil {
		s.mu.Lock()
		s.status = StatusAuthFailure
		s.lastError = err.Error()
		s.mu.Unlock()
		return "", StatusAuthFailure, err
	}

	s.mu.Lock()
	s.pairingCode = code
	s.status = StatusPairingCodeReady
	s.lastError = ""
	s.mu.Unlock()

	return code, StatusPairingCodeReady, nil
}

// SendMessage sends a plain text WhatsApp message to the given phone number.
func (s *Service) SendMessage(ctx context.Context, phoneNumber, text string) (string, error) {
	s.mu.Lock()
	client := s.client
	status := s.status
	s.mu.Unlock()

	if status != StatusReady || client == nil || !client.IsConnected() {
		return "", fmt.Errorf("WhatsApp client is not ready (status: %s)", status)
	}

	digits := sanitizeDigits(phoneNumber)
	if digits == "" {
		return "", errors.New("Invalid recipient phone number.")
	}

	jid := types.NewJID(digits, types.DefaultUserServer)
	msg := &waE2E.Message{
		Conversation: proto.String(text),
	}

	resp, err := client.SendMessage(ctx, jid, msg)
	if err != nil {
		return "", err
	}
	return string(resp.ID), nil
}

// Disconnect logs out and resets the WhatsApp client session.
func (s *Service) Disconnect(ctx context.Context) error {
	s.mu.Lock()
	client := s.client
	container := s.container
	s.client = nil
	s.container = nil
	s.status = StatusDisconnected
	s.connectedPhone = ""
	s.pairingCode = ""
	s.lastError = ""
	s.mu.Unlock()

	if client != nil {
		if client.IsLoggedIn() {
			_ = client.Logout(ctx)
		}
		client.Disconnect()
	}
	if container != nil {
		_ = container.Close()
	}
	return nil
}
