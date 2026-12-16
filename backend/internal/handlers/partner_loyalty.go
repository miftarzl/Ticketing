package handlers

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"ticketing-backend/internal/firestore"
	"ticketing-backend/internal/services"

	"github.com/gin-gonic/gin"
)

const (
	loyaltyPointValue       = 100
	minPartnerVoucherPoints = 50
)

func validPartnerRedemptionPoints(redemptionType string, points int) bool {
	if points <= 0 || points > math.MaxInt/loyaltyPointValue {
		return false
	}
	return redemptionType != "voucher" || points >= minPartnerVoucherPoints
}

type partnerSettings struct {
	VouchersURL  string
	TransfersURL string
	APIKey       string
	Secret       string
}

func (h *Handler) loadPartnerSettings(ctx context.Context) (partnerSettings, error) {
	doc, err := h.Store.FS.GetDoc(ctx, "settings", "loyalty_partner")
	if err == firestore.ErrNotFound {
		return partnerSettings{}, nil
	}
	if err != nil {
		return partnerSettings{}, err
	}
	return partnerSettings{
		VouchersURL:  services.Str(doc.Data["vouchersUrl"]),
		TransfersURL: services.Str(doc.Data["transfersUrl"]),
		APIKey:       services.Str(doc.Data["apiKey"]),
		Secret:       services.Str(doc.Data["secret"]),
	}, nil
}

func partnerSettingsResponse(settings partnerSettings) gin.H {
	return gin.H{
		"vouchersUrl":        settings.VouchersURL,
		"transfersUrl":       settings.TransfersURL,
		"apiKeyConfigured":   settings.APIKey != "",
		"secretConfigured":   settings.Secret != "",
		"pointsToRupiahRate": loyaltyPointValue,
	}
}

func (h *Handler) GetPartnerLoyaltyAvailability(c *gin.Context) {
	settings, err := h.loadPartnerSettings(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memuat konfigurasi partner."})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"vouchersEnabled":    settings.VouchersURL != "" && settings.APIKey != "" && settings.Secret != "",
		"transfersEnabled":   settings.TransfersURL != "" && settings.APIKey != "" && settings.Secret != "",
		"pointsToRupiahRate": loyaltyPointValue,
	})
}

func (h *Handler) AdminGetPartnerLoyaltySettings(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "roles.manage"); !ok {
		return
	}
	settings, err := h.loadPartnerSettings(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memuat konfigurasi partner."})
		return
	}
	c.JSON(http.StatusOK, gin.H{"settings": partnerSettingsResponse(settings)})
}

func (h *Handler) AdminUpdatePartnerLoyaltySettings(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "roles.manage"); !ok {
		return
	}
	var body struct {
		VouchersURL  *string `json:"vouchersUrl"`
		TransfersURL *string `json:"transfersUrl"`
		APIKey       *string `json:"apiKey"`
		Secret       *string `json:"secret"`
		ClearAPIKey  bool    `json:"clearApiKey"`
		ClearSecret  bool    `json:"clearSecret"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON konfigurasi partner tidak valid."})
		return
	}
	settings, err := h.loadPartnerSettings(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memuat konfigurasi partner."})
		return
	}
	if body.VouchersURL != nil {
		settings.VouchersURL = strings.TrimSpace(*body.VouchersURL)
	}
	if body.TransfersURL != nil {
		settings.TransfersURL = strings.TrimSpace(*body.TransfersURL)
	}
	if body.APIKey != nil && strings.TrimSpace(*body.APIKey) != "" {
		settings.APIKey = strings.TrimSpace(*body.APIKey)
	}
	if body.Secret != nil && strings.TrimSpace(*body.Secret) != "" {
		settings.Secret = strings.TrimSpace(*body.Secret)
	}
	if body.ClearAPIKey {
		settings.APIKey = ""
	}
	if body.ClearSecret {
		settings.Secret = ""
	}
	if err := validatePartnerURL(settings.VouchersURL); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "URL voucher harus berupa URL HTTPS yang valid."})
		return
	}
	if err := validatePartnerURL(settings.TransfersURL); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "URL transfer harus berupa URL HTTPS yang valid."})
		return
	}
	if err := h.Store.FS.SetDoc(c.Request.Context(), "settings", "loyalty_partner", map[string]any{
		"vouchersUrl":  settings.VouchersURL,
		"transfersUrl": settings.TransfersURL,
		"apiKey":       settings.APIKey,
		"secret":       settings.Secret,
		"updatedAt":    services.NowISO(),
	}); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal menyimpan konfigurasi partner."})
		return
	}
	c.JSON(http.StatusOK, gin.H{"settings": partnerSettingsResponse(settings)})
}

type partnerConnectionResult struct {
	Status     string `json:"status"`
	Message    string `json:"message"`
	HTTPStatus int    `json:"httpStatus,omitempty"`
}

func (h *Handler) AdminTestPartnerLoyaltySettings(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "roles.manage"); !ok {
		return
	}
	settings, err := h.loadPartnerSettings(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memuat konfigurasi partner."})
		return
	}
	vouchers := testPartnerEndpoint(c.Request.Context(), http.DefaultClient, settings.VouchersURL, settings.APIKey, settings.Secret)
	transfers := testPartnerEndpoint(c.Request.Context(), http.DefaultClient, settings.TransfersURL, settings.APIKey, settings.Secret)
	c.JSON(http.StatusOK, gin.H{"results": gin.H{
		"vouchers":  vouchers,
		"transfers": transfers,
	}})
}

func testPartnerEndpoint(ctx context.Context, client *http.Client, target, apiKey, secret string) partnerConnectionResult {
	if target == "" {
		return partnerConnectionResult{Status: "not_configured", Message: "URL endpoint belum diatur."}
	}
	if err := validatePartnerURL(target); err != nil {
		return partnerConnectionResult{Status: "invalid", Message: "URL harus HTTPS yang valid."}
	}
	if apiKey == "" || secret == "" {
		return partnerConnectionResult{Status: "not_configured", Message: "API Key dan HMAC Secret belum lengkap."}
	}

	timestamp := fmt.Sprintf("%d", time.Now().Unix())
	probeBody := []byte("{}")
	idempotencyKey, err := newUUID()
	if err != nil {
		return partnerConnectionResult{Status: "invalid", Message: "Gagal membuat kunci tes koneksi."}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(probeBody))
	if err != nil {
		return partnerConnectionResult{Status: "invalid", Message: "URL endpoint tidak valid."}
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-api-key", apiKey)
	req.Header.Set("x-timestamp", timestamp)
	req.Header.Set("x-signature", partnerSignature(secret, timestamp, probeBody))
	req.Header.Set("idempotency-key", idempotencyKey)

	safeClient := *client
	safeClient.Timeout = 5 * time.Second
	safeClient.CheckRedirect = func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}
	resp, err := safeClient.Do(req)
	if err != nil {
		return partnerConnectionResult{Status: "unreachable", Message: "Tidak dapat menghubungi endpoint (DNS, TLS, atau timeout)."}
	}
	defer resp.Body.Close()

	responseBody, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return partnerConnectionResult{Status: "server_error", HTTPStatus: resp.StatusCode, Message: "Gagal membaca respons endpoint partner."}
	}
	var responseError struct {
		Error string `json:"error"`
	}
	responseDecodeErr := json.Unmarshal(responseBody, &responseError)

	switch {
	case resp.StatusCode == http.StatusBadRequest:
		if responseDecodeErr == nil && responseError.Error == "Validation failed" {
			return partnerConnectionResult{
				Status: "connected", HTTPStatus: resp.StatusCode,
				Message: "Autentikasi valid. Payload tes ditolak validasi sebelum transaksi dibuat.",
			}
		}
		return partnerConnectionResult{
			Status: "reachable", HTTPStatus: resp.StatusCode,
			Message: "Server merespons HTTP 400, tetapi tidak mengembalikan validasi probe yang diharapkan.",
		}
	case resp.StatusCode == http.StatusUnauthorized:
		if responseDecodeErr == nil && responseError.Error == "Invalid or inactive partner" {
			return partnerConnectionResult{
				Status: "auth_failed", HTTPStatus: resp.StatusCode,
				Message: "API Key tidak ditemukan atau partner tidak aktif pada database API.",
			}
		}
		if responseDecodeErr == nil && responseError.Error == "Invalid HMAC signature" {
			return partnerConnectionResult{
				Status: "auth_failed", HTTPStatus: resp.StatusCode,
				Message: "API Key dikenali, tetapi signature HMAC ditolak. Periksa secret, timestamp, dan body.",
			}
		}
		return partnerConnectionResult{
			Status: "auth_failed", HTTPStatus: resp.StatusCode,
			Message: "Endpoint menolak autentikasi (HTTP 401); alasan respons tidak dikenali.",
		}
	case resp.StatusCode >= http.StatusOK && resp.StatusCode < http.StatusMultipleChoices:
		return partnerConnectionResult{
			Status: "connected", HTTPStatus: resp.StatusCode,
			Message: fmt.Sprintf("Endpoint merespons HTTP %d.", resp.StatusCode),
		}
	case resp.StatusCode == http.StatusForbidden:
		return partnerConnectionResult{
			Status: "auth_failed", HTTPStatus: resp.StatusCode,
			Message: fmt.Sprintf("Endpoint terjangkau, tetapi menolak autentikasi (HTTP %d).", resp.StatusCode),
		}
	case resp.StatusCode >= http.StatusInternalServerError:
		return partnerConnectionResult{
			Status: "server_error", HTTPStatus: resp.StatusCode,
			Message: fmt.Sprintf("Server partner bermasalah (HTTP %d).", resp.StatusCode),
		}
	default:
		return partnerConnectionResult{
			Status: "reachable", HTTPStatus: resp.StatusCode,
			Message: fmt.Sprintf("Server terjangkau (HTTP %d), tetapi belum mengonfirmasi autentikasi.", resp.StatusCode),
		}
	}
}

func validatePartnerURL(raw string) error {
	if raw == "" {
		return nil
	}
	u, err := url.Parse(raw)
	if err != nil || !u.IsAbs() || u.Hostname() == "" || u.User != nil || u.Fragment != "" {
		return fmt.Errorf("invalid HTTPS partner URL")
	}
	if u.Scheme != "https" && !(u.Scheme == "http" && allowInsecurePartnerHTTP()) {
		return fmt.Errorf("invalid HTTPS partner URL")
	}
	return nil
}

func allowInsecurePartnerHTTP() bool {
	return strings.EqualFold(strings.TrimSpace(os.Getenv("APP_ENV")), "development") &&
		strings.EqualFold(strings.TrimSpace(os.Getenv("PARTNER_ALLOW_INSECURE_HTTP")), "true")
}

type voucherPartnerRequest struct {
	PartnerTxID   string `json:"partner_tx_id"`
	CustomerEmail string `json:"customer_email"`
	Amount        int    `json:"amount"`
}

type transferPartnerRequest struct {
	PartnerTxID    string `json:"partner_tx_id"`
	UserIdentifier string `json:"user_identifier"`
	Points         int    `json:"points"`
}

func newUUID() (string, error) {
	var raw [16]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	raw[6] = (raw[6] & 0x0f) | 0x40
	raw[8] = (raw[8] & 0x3f) | 0x80
	encoded := hex.EncodeToString(raw[:])
	return encoded[:8] + "-" + encoded[8:12] + "-" + encoded[12:16] + "-" + encoded[16:20] + "-" + encoded[20:], nil
}

func validUUID(value string) bool {
	clean := strings.ReplaceAll(value, "-", "")
	if len(clean) != 32 {
		return false
	}
	_, err := hex.DecodeString(clean)
	return err == nil
}

func partnerSignature(secret, timestamp string, rawBody []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write([]byte(timestamp + "."))
	_, _ = mac.Write(rawBody)
	return hex.EncodeToString(mac.Sum(nil))
}

func postPartnerRequest(ctx context.Context, client *http.Client, target, apiKey, secret, idempotencyKey string, payload any) ([]byte, int, error) {
	rawBody, err := json.Marshal(payload)
	if err != nil {
		return nil, 0, err
	}
	timestamp := fmt.Sprintf("%d", time.Now().Unix())
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(rawBody))
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-api-key", apiKey)
	req.Header.Set("x-timestamp", timestamp)
	req.Header.Set("x-signature", partnerSignature(secret, timestamp, rawBody))
	req.Header.Set("idempotency-key", idempotencyKey)

	safeClient := *client
	safeClient.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	resp, err := safeClient.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	responseBody, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	return responseBody, resp.StatusCode, err
}

func extractVoucherCode(value any) string {
	switch typed := value.(type) {
	case map[string]any:
		for _, key := range []string{"voucher_code", "voucherCode"} {
			if code := strings.TrimSpace(services.Str(typed[key])); code != "" {
				return code
			}
		}
		for _, child := range typed {
			if code := extractVoucherCode(child); code != "" {
				return code
			}
		}
	case []any:
		for _, child := range typed {
			if code := extractVoucherCode(child); code != "" {
				return code
			}
		}
	}
	return ""
}

func (h *Handler) RedeemPartnerVoucher(c *gin.Context) {
	h.redeemPartnerLoyalty(c, "voucher")
}

func (h *Handler) RedeemPartnerTransfer(c *gin.Context) {
	h.redeemPartnerLoyalty(c, "transfer")
}

func (h *Handler) redeemPartnerLoyalty(c *gin.Context, redemptionType string) {
	user := h.AuthUser(c)
	if user == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Silakan masuk dulu untuk menukar poin."})
		return
	}
	var body struct {
		Points         int    `json:"points"`
		IdempotencyKey string `json:"idempotencyKey"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Data penukaran tidak valid."})
		return
	}
	if !validPartnerRedemptionPoints(redemptionType, body.Points) {
		if redemptionType == "voucher" && body.Points > 0 && body.Points < minPartnerVoucherPoints {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Voucher partner minimal 50 poin."})
			return
		}
		c.JSON(http.StatusBadRequest, gin.H{"error": "Masukkan jumlah poin yang valid."})
		return
	}
	idempotencyKey := strings.ToLower(strings.TrimSpace(body.IdempotencyKey))
	if idempotencyKey == "" {
		var err error
		idempotencyKey, err = newUUID()
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal membuat ID transaksi."})
			return
		}
	} else if !validUUID(idempotencyKey) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID transaksi tidak valid."})
		return
	}

	ctx := c.Request.Context()
	email := strings.ToLower(strings.TrimSpace(services.Str(user["email"])))
	settings, err := h.loadPartnerSettings(ctx)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal membaca konfigurasi partner."})
		return
	}
	target := settings.VouchersURL
	if redemptionType == "transfer" {
		target = settings.TransfersURL
	}
	if target == "" || settings.APIKey == "" || settings.Secret == "" {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "Integrasi partner belum dikonfigurasi oleh admin."})
		return
	}
	if err := validatePartnerURL(target); err != nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "URL integrasi partner tidak valid."})
		return
	}

	transaction, err := h.Store.FS.GetDoc(ctx, "loyalty_redemptions", idempotencyKey)
	if err == nil {
		if !strings.EqualFold(services.Str(transaction.Data["email"]), email) || services.Str(transaction.Data["redemptionType"]) != redemptionType {
			c.JSON(http.StatusConflict, gin.H{"error": "ID transaksi sudah digunakan."})
			return
		}
		if services.Str(transaction.Data["status"]) == "completed" {
			h.respondPartnerRedemption(c, transaction.ID, transaction.Data, email)
			return
		}
		if services.Str(transaction.Data["status"]) == "failed" {
			c.JSON(http.StatusConflict, gin.H{"error": "Transaksi ini gagal. Silakan buat penukaran baru."})
			return
		}
		body.Points = services.Int(transaction.Data["pointsCost"])
	} else if err != firestore.ErrNotFound {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memeriksa transaksi penukaran."})
		return
	}

	available := h.Store.ComputeLoyaltyPoints(ctx, email)
	if transaction == nil && available < body.Points {
		c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf("Poin kamu (%d) belum cukup untuk penukaran ini (%d poin).", available, body.Points)})
		return
	}

	var partnerRequest any
	var rawPartnerRequest string
	if transaction != nil {
		rawPartnerRequest = services.Str(transaction.Data["partnerRequestBody"])
		if err := json.Unmarshal([]byte(rawPartnerRequest), &partnerRequest); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Data transaksi partner tidak valid."})
			return
		}
		target = services.Str(transaction.Data["partnerUrl"])
	} else {
		partnerTxID := "TMII-" + strings.ReplaceAll(idempotencyKey, "-", "")
		if redemptionType == "voucher" {
			partnerRequest = voucherPartnerRequest{
				PartnerTxID: partnerTxID, CustomerEmail: email,
				Amount: body.Points * loyaltyPointValue,
			}
		} else {
			partnerRequest = transferPartnerRequest{
				PartnerTxID: partnerTxID, UserIdentifier: email, Points: body.Points,
			}
		}
		raw, err := json.Marshal(partnerRequest)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal menyiapkan data transaksi partner."})
			return
		}
		rawPartnerRequest = string(raw)
		transactionData := map[string]any{
			"email": email, "redemptionType": redemptionType, "pointsCost": body.Points,
			"amount":      body.Points * loyaltyPointValue,
			"partnerTxID": partnerTxID, "idempotencyKey": idempotencyKey,
			"partnerUrl": target, "partnerRequestBody": rawPartnerRequest,
			"status": "pending", "createdAt": services.NowISO(),
		}
		err = h.Store.FS.CreateDoc(ctx, "loyalty_redemptions", idempotencyKey, transactionData)
		if err == firestore.ErrConflict {
			transaction, err = h.Store.FS.GetDoc(ctx, "loyalty_redemptions", idempotencyKey)
			if err != nil || !strings.EqualFold(services.Str(transaction.Data["email"]), email) || services.Str(transaction.Data["redemptionType"]) != redemptionType {
				c.JSON(http.StatusConflict, gin.H{"error": "ID transaksi sudah digunakan."})
				return
			}
			if services.Str(transaction.Data["status"]) == "completed" {
				h.respondPartnerRedemption(c, transaction.ID, transaction.Data, email)
				return
			}
			if services.Str(transaction.Data["status"]) == "failed" {
				c.JSON(http.StatusConflict, gin.H{"error": "Transaksi ini gagal. Silakan buat penukaran baru."})
				return
			}
			rawPartnerRequest = services.Str(transaction.Data["partnerRequestBody"])
			if err := json.Unmarshal([]byte(rawPartnerRequest), &partnerRequest); err != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "Data transaksi partner tidak valid."})
				return
			}
			target = services.Str(transaction.Data["partnerUrl"])
			body.Points = services.Int(transaction.Data["pointsCost"])
		} else if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal mencatat transaksi penukaran."})
			return
		} else {
			transaction = &firestore.Doc{ID: idempotencyKey, Data: transactionData}
		}
	}

	if err := validatePartnerURL(target); err != nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "URL integrasi partner tidak valid."})
		return
	}

	responseBody, statusCode, err := postPartnerRequest(
		ctx, &http.Client{Timeout: 20 * time.Second}, target, settings.APIKey, settings.Secret, idempotencyKey, json.RawMessage(rawPartnerRequest),
	)
	if err != nil || statusCode < http.StatusOK || statusCode >= http.StatusMultipleChoices {
		if statusCode >= http.StatusBadRequest && statusCode < http.StatusInternalServerError {
			transaction.Data["status"] = "failed"
			transaction.Data["partnerError"] = fmt.Sprintf("Partner menolak transaksi (%d).", statusCode)
			if saveErr := h.Store.FS.SetDoc(ctx, "loyalty_redemptions", transaction.ID, transaction.Data); saveErr != nil {
				c.JSON(http.StatusBadGateway, gin.H{"error": "Partner menolak transaksi dan status gagal tidak dapat disimpan."})
				return
			}
			c.JSON(http.StatusBadGateway, gin.H{"error": fmt.Sprintf("Partner menolak transaksi (%d).", statusCode)})
			return
		}
		c.JSON(http.StatusBadGateway, gin.H{
			"error":          "Partner belum mengonfirmasi transaksi. Gunakan tombol coba lagi di riwayat agar idempotency key tetap sama.",
			"idempotencyKey": idempotencyKey,
		})
		return
	}

	voucherCode := ""
	if redemptionType == "voucher" {
		var response any
		if json.Unmarshal(responseBody, &response) == nil {
			voucherCode = extractVoucherCode(response)
		}
	}
	transaction.Data["status"] = "completed"
	transaction.Data["voucherCode"] = voucherCode
	transaction.Data["completedAt"] = services.NowISO()
	delete(transaction.Data, "partnerError")
	if err := h.Store.FS.SetDoc(ctx, "loyalty_redemptions", transaction.ID, transaction.Data); err != nil {
		c.JSON(http.StatusBadGateway, gin.H{
			"error":          "Partner menerima transaksi, tetapi statusnya belum tersimpan. Coba lagi dari riwayat dengan ID transaksi yang sama.",
			"idempotencyKey": idempotencyKey,
		})
		return
	}
	h.respondPartnerRedemption(c, transaction.ID, transaction.Data, email)
}

func (h *Handler) respondPartnerRedemption(c *gin.Context, id string, data map[string]any, email string) {
	redemption := map[string]any{
		"id": id, "redemptionType": services.Str(data["redemptionType"]),
		"pointsCost": services.Int(data["pointsCost"]), "amount": services.Int(data["amount"]),
		"voucherCode": services.Str(data["voucherCode"]), "partnerTxID": services.Str(data["partnerTxID"]),
		"idempotencyKey": services.Str(data["idempotencyKey"]), "status": services.Str(data["status"]),
		"createdAt": services.Str(data["createdAt"]),
	}
	c.JSON(http.StatusCreated, gin.H{
		"redemption": redemption,
		"points":     h.Store.ComputeLoyaltyPoints(c.Request.Context(), email),
	})
}
