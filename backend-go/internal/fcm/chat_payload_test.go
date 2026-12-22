package fcm

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"reminder-backend-go/internal/config"
)

type testTransport func(*http.Request) (*http.Response, error)

func (f testTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestChatDataOnlyPayload(t *testing.T) {
	s := NewService(nil, &config.Config{})
	s.cachedToken = "cached-test-token"
	s.tokenExpiresAt = time.Now().Add(time.Hour).Unix()
	// Configuration is checked before the cache.
	s.cfg.Firebase.ProjectID = "test"
	s.cfg.Firebase.ClientEmail = "test@example.invalid"
	s.cfg.Firebase.PrivateKey = "unused-cached-key"
	called := false
	s.httpClient = &http.Client{Transport: testTransport(func(r *http.Request) (*http.Response, error) {
		called = true
		var request struct{ Message map[string]json.RawMessage }
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Fatal(err)
		}
		if _, exists := request.Message["notification"]; exists {
			t.Fatal("data-only payload contains notification")
		}
		var data map[string]string
		if err := json.Unmarshal(request.Message["data"], &data); err != nil {
			t.Fatal(err)
		}
		if data["type"] != "new_comment" || data["recipientId"] != "2" {
			t.Fatal(data)
		}
		var wrapped map[string]string
		if err := json.Unmarshal([]byte(data["body"]), &wrapped); err != nil {
			t.Fatal(err)
		}
		if wrapped["commentId"] != "c" || wrapped["eventId"] != "comment:c" {
			t.Fatal(wrapped)
		}
		var android map[string]string
		_ = json.Unmarshal(request.Message["android"], &android)
		if android["priority"] != "high" {
			t.Fatal(android)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader("{}"))}, nil
	})}
	s.sendToToken(context.Background(), "device", PushNotificationPayload{DataOnly: true, Data: map[string]string{
		"type": "new_comment", "taskId": "t", "commentId": "c", "recipientId": "2", "eventId": "comment:c", "backgroundSync": "1",
	}}, 2)
	if !called {
		t.Fatal("FCM request was not sent")
	}
}
