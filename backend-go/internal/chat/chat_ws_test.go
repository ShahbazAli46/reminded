package chat

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/gorilla/websocket"
	"reminder-backend-go/internal/config"
)

type wsAuthDriver struct{}
type wsAuthConn struct{ allow bool }
type wsAuthRows struct {
	allow bool
	done  bool
}

func (wsAuthDriver) Open(name string) (driver.Conn, error) {
	return wsAuthConn{allow: name == "allow"}, nil
}
func (wsAuthConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("unused") }
func (wsAuthConn) Close() error                        { return nil }
func (wsAuthConn) Begin() (driver.Tx, error)           { return nil, errors.New("unused") }
func (c wsAuthConn) QueryContext(context.Context, string, []driver.NamedValue) (driver.Rows, error) {
	return &wsAuthRows{allow: c.allow}, nil
}
func (*wsAuthRows) Columns() []string { return []string{"id"} }
func (*wsAuthRows) Close() error      { return nil }
func (r *wsAuthRows) Next(v []driver.Value) error {
	if !r.allow || r.done {
		return io.EOF
	}
	r.done = true
	v[0] = "task-1"
	return nil
}

var wsAuthRegisterOnce sync.Once

func openWSAuthDB(t *testing.T, mode string) *sql.DB {
	t.Helper()
	wsAuthRegisterOnce.Do(func() {
		sql.Register("chat-ws-auth-test", wsAuthDriver{})
	})
	pool, err := sql.Open("chat-ws-auth-test", mode)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = pool.Close() })
	return pool
}

func signTestJWT(t *testing.T, secret string, userID int64) string {
	t.Helper()
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"userId":      userID,
		"phoneNumber": "+15550001111",
		"exp":         time.Now().Add(time.Hour).Unix(),
	})
	signed, err := tok.SignedString([]byte(secret))
	if err != nil {
		t.Fatal(err)
	}
	return signed
}

func TestWebSocketAuthBeforeUpgrade(t *testing.T) {
	cfg := &config.Config{JWTSecret: "ws-secret"}
	validToken := signTestJWT(t, cfg.JWTSecret, 42)

	cases := []struct {
		name       string
		dbMode     string
		authHeader string
		wantStatus int
	}{
		{"missing token", "allow", "", http.StatusUnauthorized},
		{"invalid token", "allow", "Bearer not-a-jwt", http.StatusUnauthorized},
		{"non participant", "deny", "Bearer " + validToken, http.StatusForbidden},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			pool := openWSAuthDB(t, tc.dbMode)
			mux := http.NewServeMux()
			RegisterRoutes(mux, pool, cfg, NewService(pool, nil))
			srv := httptest.NewServer(mux)
			defer srv.Close()

			headers := http.Header{}
			if tc.authHeader != "" {
				headers.Set("Authorization", tc.authHeader)
			}
			wsURL := "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws/chat/task-1"
			conn, resp, err := websocket.DefaultDialer.Dial(wsURL, headers)
			if err == nil {
				_ = conn.Close()
				t.Fatalf("expected handshake rejection (%d), but connection upgraded", tc.wantStatus)
			}
			if resp == nil || resp.StatusCode != tc.wantStatus {
				got := 0
				if resp != nil {
					got = resp.StatusCode
				}
				t.Fatalf("got HTTP status %d, want %d (err=%v)", got, tc.wantStatus, err)
			}
		})
	}
}

func TestWebSocketPingPongAndDeadClientTimeout(t *testing.T) {
	origPing, origPong, origWrite := pingPeriod, pongWait, writeWait
	pingPeriod = 40 * time.Millisecond
	pongWait = 120 * time.Millisecond
	writeWait = 100 * time.Millisecond
	t.Cleanup(func() {
		pingPeriod, pongWait, writeWait = origPing, origPong, origWrite
	})

	pool := openWSAuthDB(t, "allow")
	cfg := &config.Config{JWTSecret: "ws-secret"}
	service := NewService(pool, nil)
	mux := http.NewServeMux()
	RegisterRoutes(mux, pool, cfg, service)
	srv := httptest.NewServer(mux)
	defer srv.Close()

	headers := http.Header{}
	headers.Set("Authorization", "Bearer "+signTestJWT(t, cfg.JWTSecret, 7))
	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws/chat/task-1"

	// 1) Healthy client replying to pings stays connected past pongWait.
	conn, resp, err := websocket.DefaultDialer.Dial(wsURL, headers)
	if err != nil {
		t.Fatalf("dial failed: %v (resp=%v)", err, resp)
	}
	var ready map[string]any
	if err := conn.ReadJSON(&ready); err != nil || ready["type"] != "chat:ready" {
		_ = conn.Close()
		t.Fatalf("expected chat:ready, got %v err=%v", ready, err)
	}

	var pings atomic.Int64
	conn.SetPingHandler(func(appData string) error {
		pings.Add(1)
		return conn.WriteControl(websocket.PongMessage, []byte(appData), time.Now().Add(time.Second))
	})

	readDone := make(chan error, 1)
	go func() {
		for {
			if _, _, err := conn.ReadMessage(); err != nil {
				readDone <- err
				return
			}
		}
	}()

	time.Sleep(220 * time.Millisecond)
	select {
	case err := <-readDone:
		t.Fatalf("healthy client disconnected prematurely: %v", err)
	default:
	}
	if pings.Load() == 0 {
		t.Fatal("expected server to send at least one ping")
	}
	_ = conn.Close()

	// 2) Dead client that ignores pings is evicted after pongWait.
	deadConn, _, err := websocket.DefaultDialer.Dial(wsURL, headers)
	if err != nil {
		t.Fatalf("dial dead client failed: %v", err)
	}
	defer deadConn.Close()
	if err := deadConn.ReadJSON(&ready); err != nil {
		t.Fatalf("expected chat:ready for dead client: %v", err)
	}
	deadConn.SetPingHandler(func(string) error { return nil }) // swallow pings without replying

	deadDone := make(chan struct{})
	go func() {
		defer close(deadDone)
		for {
			if _, _, err := deadConn.ReadMessage(); err != nil {
				return
			}
		}
	}()

	select {
	case <-deadDone:
	case <-time.After(1 * time.Second):
		t.Fatal("dead client was not closed after pongWait expired")
	}
}

func TestHubBroadcastEvictsFullClientWithoutBlockingSibling(t *testing.T) {
	origBuf := clientSendBufferSize
	clientSendBufferSize = 2
	t.Cleanup(func() { clientSendBufferSize = origBuf })

	hub := NewHub()
	stalled := NewClient(nil, 1) // no write pump started, so buffer fills immediately
	stalled.send <- []byte(`{"n":1}`)
	stalled.send <- []byte(`{"n":2}`)

	healthy := NewClient(nil, 2)
	hub.Join("room", stalled)
	hub.Join("room", healthy)

	hub.Broadcast("room", map[string]any{"type": "typing:start", "userId": 9}, nil)

	select {
	case <-stalled.done:
	default:
		t.Fatal("expected stalled client to be closed when send buffer is full")
	}

	select {
	case got := <-healthy.send:
		if !strings.Contains(string(got), `"typing:start"`) {
			t.Fatalf("unexpected payload for healthy client: %s", string(got))
		}
	default:
		t.Fatal("healthy client did not receive broadcast")
	}
}
