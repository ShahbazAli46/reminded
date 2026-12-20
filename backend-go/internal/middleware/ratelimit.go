package middleware

import (
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"reminder-backend-go/internal/utils"
)

type bucket struct {
	tokens   float64
	lastSeen time.Time
}

// RateLimiter is a lightweight, stdlib-only in-memory token-bucket limiter
// with periodic cleanup so memory stays bounded on small servers.
type RateLimiter struct {
	mu       sync.Mutex
	buckets  map[string]*bucket
	rate     float64 // tokens added per second
	capacity float64 // max burst tokens
}

func NewRateLimiter(perMinute int, burst int) *RateLimiter {
	if perMinute < 1 {
		perMinute = 60
	}
	if burst < 1 {
		burst = perMinute
	}
	rl := &RateLimiter{
		buckets:  make(map[string]*bucket),
		rate:     float64(perMinute) / 60.0,
		capacity: float64(burst),
	}
	go rl.cleanupLoop()
	return rl
}

func (rl *RateLimiter) cleanupLoop() {
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()
	for range ticker.C {
		cutoff := time.Now().Add(-10 * time.Minute)
		rl.mu.Lock()
		for key, b := range rl.buckets {
			if b.lastSeen.Before(cutoff) {
				delete(rl.buckets, key)
			}
		}
		rl.mu.Unlock()
	}
}

func (rl *RateLimiter) allow(key string) (bool, int) {
	now := time.Now()
	rl.mu.Lock()
	defer rl.mu.Unlock()

	b, ok := rl.buckets[key]
	if !ok {
		rl.buckets[key] = &bucket{
			tokens:   rl.capacity - 1,
			lastSeen: now,
		}
		return true, 0
	}

	elapsed := now.Sub(b.lastSeen).Seconds()
	b.lastSeen = now
	b.tokens += elapsed * rl.rate
	if b.tokens > rl.capacity {
		b.tokens = rl.capacity
	}

	if b.tokens >= 1 {
		b.tokens -= 1
		return true, 0
	}

	retryAfter := int((1 - b.tokens) / rl.rate)
	if retryAfter < 1 {
		retryAfter = 1
	}
	return false, retryAfter
}

// ClientIP extracts the real client IP behind Cloudflare / Caddy.
func ClientIP(r *http.Request) string {
	if cf := strings.TrimSpace(r.Header.Get("CF-Connecting-IP")); cf != "" {
		return cf
	}
	if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
		if first, _, ok := strings.Cut(xff, ","); ok {
			return strings.TrimSpace(first)
		}
		return xff
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil && host != "" {
		return host
	}
	return r.RemoteAddr
}

func (rl *RateLimiter) wrap(keyFn func(*http.Request) string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			allowed, retryAfter := rl.allow(keyFn(r))
			if !allowed {
				w.Header().Set("Retry-After", strconv.Itoa(retryAfter))
				utils.WriteError(w, http.StatusTooManyRequests, "Too many requests. Please try again shortly.", nil)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// RateLimitByIP limits requests per real client IP.
func RateLimitByIP(perMinute, burst int) func(http.Handler) http.Handler {
	rl := NewRateLimiter(perMinute, burst)
	return rl.wrap(func(r *http.Request) string {
		return "ip:" + ClientIP(r)
	})
}

// RateLimitByUserOrIP limits authenticated requests by userId and falls back to client IP.
func RateLimitByUserOrIP(perMinute, burst int) func(http.Handler) http.Handler {
	rl := NewRateLimiter(perMinute, burst)
	return rl.wrap(func(r *http.Request) string {
		if user, ok := UserFromContext(r.Context()); ok && user.UserID != 0 {
			return "user:" + strconv.FormatInt(user.UserID, 10)
		}
		return "ip:" + ClientIP(r)
	})
}
