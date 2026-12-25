package chat

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"github.com/golang-jwt/jwt/v5"
	"io"
	"net/http"
	"net/http/httptest"
	"reminder-backend-go/internal/config"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

type notifyDriver struct{}
type notifyConn struct{ suppressed bool }
type notifyRows struct {
	values []driver.Value
	done   bool
}

func (notifyDriver) Open(name string) (driver.Conn, error) {
	return notifyConn{suppressed: name == "muted"}, nil
}
func (notifyConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("unused") }
func (notifyConn) Close() error                        { return nil }
func (notifyConn) Begin() (driver.Tx, error)           { return nil, errors.New("unused") }
func (c notifyConn) QueryContext(_ context.Context, query string, _ []driver.NamedValue) (driver.Rows, error) {
	if strings.Contains(query, "COUNT(*)") {
		var count int64
		if c.suppressed {
			count = 1
		}
		return &notifyRows{values: []driver.Value{count}}, nil
	}
	return &notifyRows{values: []driver.Value{int64(1), int64(2)}}, nil
}
func (r *notifyRows) Columns() []string {
	if len(r.values) == 1 {
		return []string{"count"}
	}
	return []string{"creator_id", "assignee_id"}
}
func (*notifyRows) Close() error { return nil }
func (r *notifyRows) Next(v []driver.Value) error {
	if r.done {
		return io.EOF
	}
	r.done = true
	copy(v, r.values)
	return nil
}

func TestCommittedLiveNotificationRecipientAndSuppression(t *testing.T) {
	sql.Register("chat-notify-test", notifyDriver{})
	for _, mode := range []string{"allowed", "muted"} {
		t.Run(mode, func(t *testing.T) {
			pool, err := sql.Open("chat-notify-test", mode)
			if err != nil {
				t.Fatal(err)
			}
			defer pool.Close()
			service := NewService(pool, nil)
			connections := make(chan *websocket.Conn, 2)
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				conn, err := (&websocket.Upgrader{}).Upgrade(w, r, nil)
				if err == nil {
					connections <- conn
				}
			}))
			defer server.Close()
			connect := func(id int64) *websocket.Conn {
				conn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(server.URL, "http"), nil)
				if err != nil {
					t.Fatal(err)
				}
				peer := <-connections
				client := NewClient(peer, id)
				client.StartWritePump()
				t.Cleanup(func() { conn.Close(); client.Close() })
				service.Hub.Join("task", client)
				return conn
			}
			sender, recipient := connect(1), connect(2)
			service.Committed("task", "comment", 1)
			recipient.SetReadDeadline(time.Now().Add(200 * time.Millisecond))
			var event map[string]string
			err = recipient.ReadJSON(&event)
			if mode == "allowed" {
				if err != nil {
					t.Fatal(err)
				}
				if event["type"] != "chat:notify" || event["recipientId"] != "2" ||
					event["taskId"] != "task" || event["commentId"] != "comment" {
					t.Fatal(event)
				}
			} else if err == nil {
				t.Fatal("muted recipient received notification")
			}
			sender.SetReadDeadline(time.Now().Add(50 * time.Millisecond))
			if err := sender.ReadJSON(&event); err == nil {
				t.Fatal("sender received notification")
			}
		})
	}
}

func TestOtherParticipant(t *testing.T) {
	for _, tc := range []struct {
		name         string
		creator      int64
		assignee     sql.NullInt64
		sender, want int64
	}{
		{"creator", 1, sql.NullInt64{Int64: 2, Valid: true}, 1, 2},
		{"assignee", 1, sql.NullInt64{Int64: 2, Valid: true}, 2, 1},
		{"outsider", 1, sql.NullInt64{Int64: 2, Valid: true}, 3, 0},
		{"self", 1, sql.NullInt64{Int64: 1, Valid: true}, 1, 0},
		{"unassigned", 1, sql.NullInt64{}, 1, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := otherParticipant(tc.creator, tc.assignee, tc.sender); got != tc.want {
				t.Fatalf("got %d want %d", got, tc.want)
			}
		})
	}
}

type ackDriver struct{}
type ackConn struct{}
type ackRows struct{ done bool }

var ackSender int64 = 1
var ackState = "sent"
var ackWrites int

func (ackDriver) Open(string) (driver.Conn, error)  { return ackConn{}, nil }
func (ackConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("unused") }
func (ackConn) Close() error                        { return nil }
func (ackConn) Begin() (driver.Tx, error)           { return nil, errors.New("unused") }
func (ackConn) QueryContext(context.Context, string, []driver.NamedValue) (driver.Rows, error) {
	return &ackRows{}, nil
}
func (ackConn) ExecContext(context.Context, string, []driver.NamedValue) (driver.Result, error) {
	ackWrites++
	if ackState != "sent" {
		return driver.RowsAffected(0), nil
	}
	ackState = "delivered"
	return driver.RowsAffected(1), nil
}
func (*ackRows) Columns() []string {
	return []string{"sender_id", "creator_id", "assignee_id", "read_state"}
}
func (*ackRows) Close() error { return nil }
func (r *ackRows) Next(v []driver.Value) error {
	if r.done {
		return io.EOF
	}
	r.done = true
	copy(v, []driver.Value{ackSender, int64(1), int64(2), ackState})
	return nil
}

func TestDeliveryACKAuthorizationAndIdempotency(t *testing.T) {
	sql.Register("chat-ack-test", ackDriver{})
	pool, err := sql.Open("chat-ack-test", "")
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	cfg := &config.Config{JWTSecret: "test-secret"}
	service := NewService(pool, nil)
	mux := http.NewServeMux()
	service.RegisterDeliveryRoute(mux, cfg)
	request := func(user int64) int {
		token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"userId": user, "exp": time.Now().Add(time.Hour).Unix()})
		signed, _ := token.SignedString([]byte(cfg.JWTSecret))
		req := httptest.NewRequest("POST", "/api/v1/tasks/t/comments/c/delivery-ack", nil)
		req.Header.Set("Authorization", "Bearer "+signed)
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, req)
		return response.Code
	}
	ackState = "sent"
	ackWrites = 0
	if request(1) != 404 || request(3) != 404 || ackWrites != 0 {
		t.Fatal("sender or outsider acknowledged a comment")
	}
	if request(2) != 200 || ackState != "delivered" {
		t.Fatal("recipient delivery acknowledgement failed")
	}
	if request(2) != 200 || ackState != "delivered" {
		t.Fatal("repeated acknowledgement failed")
	}
	ackState = "opened"
	if request(2) != 200 || ackState != "opened" {
		t.Fatal("acknowledgement regressed opened state")
	}
}
