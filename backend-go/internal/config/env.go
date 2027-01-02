package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"

	"github.com/joho/godotenv"
)

type R2Config struct {
	AccountID       string
	Endpoint        string
	Bucket          string
	Region          string
	AccessKeyID     string
	SecretAccessKey string
}

type DBConfig struct {
	Host            string
	Port            int
	User            string
	Password        string
	Database        string
	ConnectionLimit int
}

type FirebaseConfig struct {
	ProjectID   string
	ClientEmail string
	PrivateKey  string
}

type WhatsAppConfig struct {
	Provider         string
	SessionDBPath    string
	PhoneNumberID    string
	AccessToken      string
	APIVersion       string
	BaseURL          string
	OTPTemplateName  string
	OTPTemplateLang  string
	IncludeOTPButton bool
}

type Config struct {
	Port                         int
	NodeEnv                      string
	AppURL                       string
	CORSOrigins                  []string
	AdminAPIKey                  string
	JWTSecret                    string
	R2                           R2Config
	DB                           DBConfig
	AndroidBackgroundPushEnabled bool
	Firebase                     FirebaseConfig
	WhatsApp                     WhatsAppConfig
	OTPMaxPerPhoneDaily          int
	OTPGlobalHourlyLimit         int
}

func Load() (*Config, error) {
	_ = godotenv.Load()

	nodeEnv := getEnv("NODE_ENV", "development")

	adminAPIKey, err := requireSecret("ADMIN_API_KEY")
	if err != nil {
		return nil, err
	}
	jwtSecret, err := requireSecret("JWT_SECRET")
	if err != nil {
		return nil, err
	}

	var corsOrigins []string
	if raw := strings.TrimSpace(os.Getenv("CORS_ORIGIN")); raw != "" {
		for _, o := range strings.Split(raw, ",") {
			if trimmed := strings.TrimSpace(o); trimmed != "" {
				corsOrigins = append(corsOrigins, trimmed)
			}
		}
	} else if nodeEnv == "development" {
		corsOrigins = []string{"*"}
	}

	provider := strings.ToLower(strings.TrimSpace(getEnv("WHATSAPP_PROVIDER", "meta")))
	if provider != "meta" && provider != "whatsmeow" {
		return nil, fmt.Errorf("unsupported WHATSAPP_PROVIDER %q", provider)
	}
	return &Config{
		Port:        getEnvInt("PORT", 5001),
		NodeEnv:     nodeEnv,
		AppURL:      getEnv("APP_URL", "http://localhost:5001"),
		CORSOrigins: corsOrigins,
		AdminAPIKey: adminAPIKey,
		JWTSecret:   jwtSecret,
		R2: R2Config{
			AccountID:       os.Getenv("R2_ACCOUNT_ID"),
			Endpoint:        os.Getenv("R2_ENDPOINT"),
			Bucket:          getEnv("R2_BUCKET", "reminder"),
			Region:          getEnv("R2_REGION", "auto"),
			AccessKeyID:     os.Getenv("R2_ACCESS_KEY_ID"),
			SecretAccessKey: os.Getenv("R2_SECRET_ACCESS_KEY"),
		},
		DB: DBConfig{
			Host:            getEnv("DB_HOST", "127.0.0.1"),
			Port:            getEnvInt("DB_PORT", 3306),
			User:            getEnv("DB_USER", "root"),
			Password:        os.Getenv("DB_PASSWORD"),
			Database:        getEnv("DB_NAME", "reminder_app_db"),
			ConnectionLimit: getEnvInt("DB_CONNECTION_LIMIT", 10),
		},
		AndroidBackgroundPushEnabled: os.Getenv("ANDROID_BACKGROUND_PUSH_ENABLED") == "true",
		Firebase: FirebaseConfig{
			ProjectID:   os.Getenv("FIREBASE_PROJECT_ID"),
			ClientEmail: os.Getenv("FIREBASE_CLIENT_EMAIL"),
			PrivateKey:  strings.ReplaceAll(os.Getenv("FIREBASE_PRIVATE_KEY"), `\n`, "\n"),
		},
		WhatsApp: WhatsAppConfig{
			Provider:         provider,
			SessionDBPath:    getEnv("WHATSAPP_SESSION_DB_PATH", ".whatsmeow/session.db"),
			PhoneNumberID:    strings.TrimSpace(os.Getenv("WHATSAPP_PHONE_NUMBER_ID")),
			AccessToken:      strings.TrimSpace(os.Getenv("WHATSAPP_ACCESS_TOKEN")),
			APIVersion:       getEnv("WHATSAPP_API_VERSION", "v22.0"),
			BaseURL:          strings.TrimRight(getEnv("WHATSAPP_API_BASE_URL", "https://graph.facebook.com"), "/"),
			OTPTemplateName:  strings.TrimSpace(os.Getenv("WHATSAPP_OTP_TEMPLATE_NAME")),
			OTPTemplateLang:  getEnv("WHATSAPP_OTP_TEMPLATE_LANG", "en_US"),
			IncludeOTPButton: getEnv("WHATSAPP_OTP_TEMPLATE_HAS_BUTTON", "true") != "false",
		},
		OTPMaxPerPhoneDaily:  getEnvInt("OTP_MAX_PER_PHONE_DAILY", 5),
		OTPGlobalHourlyLimit: getEnvInt("OTP_GLOBAL_HOURLY_LIMIT", 100),
	}, nil
}

func requireSecret(name string) (string, error) {
	val := os.Getenv(name)
	if val == "" {
		return "", fmt.Errorf("missing required environment variable: %s", name)
	}
	return val, nil
}

func getEnv(key, fallback string) string {
	if val := os.Getenv(key); val != "" {
		return val
	}
	return fallback
}

func getEnvInt(key string, fallback int) int {
	if val := os.Getenv(key); val != "" {
		if parsed, err := strconv.Atoi(val); err == nil {
			return parsed
		}
	}
	return fallback
}
