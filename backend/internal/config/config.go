package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/joho/godotenv"
)

type Config struct {
	Port                    string
	FirebaseProjectID       string
	FirebaseAPIKey          string
	FirebaseCredentialsFile string
	TicketSecret            string
	AccountsEnabled         bool
	FrontendURL             string
	MidtransServerKey       string
	MidtransClientKey       string
	MidtransSnapURL         string
	MailUser                string
	MailPass                string
	MailHost                string
	MailPort                int
	TurnstileSiteKey        string
	TurnstileSecretKey      string
}

type settingsFile struct {
	Midtrans struct {
		ServerKey string `json:"serverKey"`
		ClientKey string `json:"clientKey"`
	} `json:"midtrans"`
	Mail struct {
		User string `json:"user"`
		Pass string `json:"pass"`
		Host string `json:"host"`
		Port int    `json:"port"`
	} `json:"mail"`
}

func readFallbackSettings() settingsFile {
	var sf settingsFile
	candidates := []string{
		filepath.Join("..", "data", "settings.json"),
		filepath.Join("data", "settings.json"),
	}
	for _, p := range candidates {
		raw, err := os.ReadFile(p)
		if err == nil && json.Unmarshal(raw, &sf) == nil {
			return sf
		}
	}
	return sf
}

func Load() Config {
	_ = godotenv.Load()
	sf := readFallbackSettings()

	port := strings.TrimSpace(os.Getenv("PORT"))
	if port == "" {
		port = "8000"
	}

	credFile := strings.TrimSpace(os.Getenv("FIREBASE_CREDENTIALS_FILE"))
	if credFile == "" {
		credFile = strings.TrimSpace(os.Getenv("GOOGLE_APPLICATION_CREDENTIALS"))
	}
	if credFile == "" {
		if _, err := os.Stat("serviceAccountKey.json"); err == nil {
			credFile = "serviceAccountKey.json"
		}
	}

	midServer := strings.TrimSpace(os.Getenv("MIDTRANS_SERVER_KEY"))
	midClient := strings.TrimSpace(os.Getenv("MIDTRANS_CLIENT_KEY"))
	if midServer == "" || midClient == "" {
		midServer = strings.TrimSpace(sf.Midtrans.ServerKey)
		midClient = strings.TrimSpace(sf.Midtrans.ClientKey)
	}

	snapURL := "https://app.sandbox.midtrans.com/snap/v1/transactions"
	if strings.EqualFold(strings.TrimSpace(os.Getenv("MIDTRANS_IS_PRODUCTION")), "true") {
		snapURL = "https://app.midtrans.com/snap/v1/transactions"
	}

	mailUser := strings.TrimSpace(os.Getenv("TMII_MAIL_USER"))
	mailPass := strings.ReplaceAll(strings.TrimSpace(os.Getenv("TMII_MAIL_PASS")), " ", "")
	if mailUser == "" || mailPass == "" {
		mailUser = strings.TrimSpace(sf.Mail.User)
		mailPass = strings.ReplaceAll(strings.TrimSpace(sf.Mail.Pass), " ", "")
	}
	mailHost := strings.TrimSpace(os.Getenv("TMII_MAIL_HOST"))
	if mailHost == "" {
		mailHost = strings.TrimSpace(sf.Mail.Host)
	}
	if mailHost == "" {
		mailHost = "smtp.gmail.com"
	}
	mailPort := 465
	if p, err := strconv.Atoi(strings.TrimSpace(os.Getenv("TMII_MAIL_PORT"))); err == nil && p > 0 {
		mailPort = p
	} else if sf.Mail.Port > 0 {
		mailPort = sf.Mail.Port
	}

	frontendURL := strings.TrimRight(strings.TrimSpace(os.Getenv("FRONTEND_URL")), "/")
	if frontendURL == "" {
		frontendURL = "http://localhost:5173"
	}

	return Config{
		Port:                    port,
		FirebaseProjectID:       strings.TrimSpace(os.Getenv("FIREBASE_PROJECT_ID")),
		FirebaseAPIKey:          strings.TrimSpace(os.Getenv("FIREBASE_API_KEY")),
		FirebaseCredentialsFile: credFile,
		TicketSecret:            strings.TrimSpace(os.Getenv("TMII_TICKET_SECRET")),
		AccountsEnabled:         strings.EqualFold(strings.TrimSpace(os.Getenv("ACCOUNTS_ENABLED")), "true"),
		FrontendURL:             frontendURL,
		MidtransServerKey:       midServer,
		MidtransClientKey:       midClient,
		MidtransSnapURL:         snapURL,
		MailUser:                mailUser,
		MailPass:                mailPass,
		MailHost:                mailHost,
		MailPort:                mailPort,
		TurnstileSiteKey:        strings.TrimSpace(os.Getenv("TURNSTILE_SITE_KEY")),
		TurnstileSecretKey:      strings.TrimSpace(os.Getenv("TURNSTILE_SECRET_KEY")),
	}
}
