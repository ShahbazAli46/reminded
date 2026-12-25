package chat

import (
	"encoding/json"
	"errors"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

var (
	// Tuned for mobile networks and reverse proxies (Nginx/Caddy/Cloudflare).
	pingPeriod              = 25 * time.Second
	pongWait                = 60 * time.Second
	writeWait               = 10 * time.Second
	clientSendBufferSize    = 32
	maxIncomingMessageBytes = int64(64 * 1024)
)

type Client struct {
	Conn         *websocket.Conn
	UserID       int64
	send         chan []byte
	done         chan struct{}
	closeOnce    sync.Once
	mu           sync.Mutex
	writeMu      sync.Mutex
	lastTypingAt time.Time
}

// NewClient constructs a WebSocket client with a bounded outgoing send queue.
func NewClient(conn *websocket.Conn, userID int64) *Client {
	return &Client{
		Conn:   conn,
		UserID: userID,
		send:   make(chan []byte, clientSendBufferSize),
		done:   make(chan struct{}),
	}
}

// StartWritePump runs a single goroutine that owns outgoing frames and ping heartbeats.
func (c *Client) StartWritePump() {
	if c.send == nil || c.done == nil {
		return
	}
	go func() {
		ticker := time.NewTicker(pingPeriod)
		defer func() {
			ticker.Stop()
			c.Close()
		}()

		for {
			select {
			case msg, ok := <-c.send:
				_ = c.Conn.SetWriteDeadline(time.Now().Add(writeWait))
				if !ok {
					_ = c.Conn.WriteMessage(websocket.CloseMessage, nil)
					return
				}
				if err := c.Conn.WriteMessage(websocket.TextMessage, msg); err != nil {
					return
				}
			case <-ticker.C:
				_ = c.Conn.SetWriteDeadline(time.Now().Add(writeWait))
				if err := c.Conn.WriteMessage(websocket.PingMessage, nil); err != nil {
					return
				}
			case <-c.done:
				return
			}
		}
	}()
}

// Close terminates the client's write pump and underlying socket safely at most once.
func (c *Client) Close() {
	if c.done == nil {
		c.closeOnce.Do(func() {
			if c.Conn != nil {
				_ = c.Conn.Close()
			}
		})
		return
	}
	c.closeOnce.Do(func() {
		close(c.done)
		if c.Conn != nil {
			_ = c.Conn.Close()
		}
	})
}

func (c *Client) AllowTyping(minInterval time.Duration) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := time.Now()
	if !c.lastTypingAt.IsZero() && now.Sub(c.lastTypingAt) < minInterval {
		return false
	}
	c.lastTypingAt = now
	return true
}

func (c *Client) ResetTypingThrottle() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.lastTypingAt = time.Time{}
}

// SendJSON enqueues a JSON message without blocking room broadcasts.
// If the client's send buffer is full (stalled connection), it closes the client.
func (c *Client) SendJSON(v any) error {
	payload, err := json.Marshal(v)
	if err != nil {
		return err
	}
	if c.send == nil || c.done == nil {
		c.writeMu.Lock()
		defer c.writeMu.Unlock()
		_ = c.Conn.SetWriteDeadline(time.Now().Add(writeWait))
		return c.Conn.WriteMessage(websocket.TextMessage, payload)
	}

	select {
	case <-c.done:
		return websocket.ErrCloseSent
	default:
	}

	select {
	case c.send <- payload:
		return nil
	case <-c.done:
		return websocket.ErrCloseSent
	default:
		c.Close()
		return errors.New("client send buffer full")
	}
}

type Hub struct {
	mu    sync.RWMutex
	rooms map[string]map[*Client]struct{}
}

func NewHub() *Hub {
	return &Hub{
		rooms: make(map[string]map[*Client]struct{}),
	}
}

func (h *Hub) Join(taskID string, client *Client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.rooms[taskID] == nil {
		h.rooms[taskID] = make(map[*Client]struct{})
	}
	h.rooms[taskID][client] = struct{}{}
}

func (h *Hub) Leave(taskID string, client *Client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	room := h.rooms[taskID]
	if room == nil {
		return
	}
	delete(room, client)
	if len(room) == 0 {
		delete(h.rooms, taskID)
	}
}

func (h *Hub) Broadcast(taskID string, message any, except *Client) {
	h.mu.RLock()
	room := h.rooms[taskID]
	targets := make([]*Client, 0, len(room))
	for c := range room {
		if c != except {
			targets = append(targets, c)
		}
	}
	h.mu.RUnlock()

	for _, c := range targets {
		_ = c.SendJSON(message)
	}
}

// BroadcastUser sends receipts only to the account that sent the message.
func (h *Hub) BroadcastUser(taskID string, userID int64, message any) {
	h.mu.RLock()
	var targets []*Client
	for client := range h.rooms[taskID] {
		if client.UserID == userID {
			targets = append(targets, client)
		}
	}
	h.mu.RUnlock()
	for _, client := range targets {
		_ = client.SendJSON(message)
	}
}

// CloseRoom removes all clients in a task room and closes their sockets (e.g. after task deletion).
func (h *Hub) CloseRoom(taskID string) {
	h.mu.Lock()
	room := h.rooms[taskID]
	if room == nil {
		h.mu.Unlock()
		return
	}
	targets := make([]*Client, 0, len(room))
	for client := range room {
		targets = append(targets, client)
	}
	delete(h.rooms, taskID)
	h.mu.Unlock()

	for _, client := range targets {
		if client.Conn != nil {
			_ = client.Conn.WriteControl(
				websocket.CloseMessage,
				websocket.FormatCloseMessage(websocket.CloseNormalClosure, "Task deleted"),
				time.Now().Add(time.Second),
			)
		}
		client.Close()
	}
}
