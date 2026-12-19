package utils

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"math/big"
	"regexp"
	"strings"
)

var nonPhoneChars = regexp.MustCompile(`[^\d+]`)

// NormalizePhoneNumber standardizes a phone number into an E.164-compatible string.
func NormalizePhoneNumber(rawPhone string) string {
	cleaned := nonPhoneChars.ReplaceAllString(strings.TrimSpace(rawPhone), "")
	if !strings.HasPrefix(cleaned, "+") {
		cleaned = "+" + cleaned
	}
	return cleaned
}

// HashPhoneNumber returns the deterministic SHA-256 hex digest of a normalized phone number.
func HashPhoneNumber(phone string) string {
	normalized := NormalizePhoneNumber(phone)
	sum := sha256.Sum256([]byte(normalized))
	return hex.EncodeToString(sum[:])
}

// GenerateOTP generates a cryptographically random 6-digit OTP code.
func GenerateOTP() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(900000))
	if err != nil {
		return "", fmt.Errorf("generate otp: %w", err)
	}
	return fmt.Sprintf("%06d", n.Int64()+100000), nil
}
