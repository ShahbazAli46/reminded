package chat

import (
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

type Client struct {
	Conn         *websocket.Conn
	UserID       int64
	mu           sync.Mutex
	lastTypingAt time.Time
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

func (c *Client) SendJSON(v any) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.Conn.WriteJSON(v)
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
		client.mu.Lock()
		_ = client.Conn.WriteControl(
			websocket.CloseMessage,
			websocket.FormatCloseMessage(websocket.CloseNormalClosure, "Task deleted"),
			time.Now().Add(time.Second),
		)
		_ = client.Conn.Close()
		client.mu.Unlock()
	}
}
