package handlers

import (
	"encoding/json"
	"fmt"
	"log"
	"math/rand"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"ticketing-backend/internal/services"

	"github.com/gin-gonic/gin"
)

func (h *Handler) GetCaptcha(c *gin.Context) {
	a := 2 + rand.Intn(18)
	b := 1 + rand.Intn(9)
	id := services.RandomHex(12)
	ans := strconv.Itoa(a + b)

	h.secMu.Lock()
	now := time.Now()
	for k, v := range h.captchas {
		if now.After(v.ExpiresAt) {
			delete(h.captchas, k)
		}
	}
	h.captchas[id] = captchaEntry{Answer: ans, ExpiresAt: now.Add(5 * time.Minute)}
	h.secMu.Unlock()

	c.JSON(http.StatusOK, gin.H{
		"captchaId": id,
		"question":  fmt.Sprintf("%d + %d = ?", a, b),
	})
}

func (h *Handler) verifyCaptcha(id, answer string) bool {
	if id == "" || strings.TrimSpace(answer) == "" {
		return false
	}
	h.secMu.Lock()
	entry, ok := h.captchas[id]
	if ok {
		delete(h.captchas, id) // single-use
	}
	h.secMu.Unlock()
	return ok && time.Now().Before(entry.ExpiresAt) && entry.Answer == strings.TrimSpace(answer)
}

func (h *Handler) allowLoginAttempt(key string) bool {
	h.secMu.Lock()
	defer h.secMu.Unlock()
	now := time.Now()
	recent := make([]time.Time, 0)
	for _, t := range h.loginAttempts[key] {
		if now.Sub(t) < time.Minute {
			recent = append(recent, t)
		}
	}
	if len(recent) >= 10 {
		h.loginAttempts[key] = recent
		return false
	}
	h.loginAttempts[key] = append(recent, now)
	return true
}

func (h *Handler) Register(c *gin.Context) {
	var body struct {
		Name         string `json:"name"`
		Email        string `json:"email"`
		Whatsapp     string `json:"whatsapp"`
		PasswordHash string `json:"passwordHash"`
		Password     string `json:"password"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
		return
	}
	passHash := strings.TrimSpace(body.PasswordHash)
	if passHash == "" && body.Password != "" {
		passHash = services.SHA256Hex(body.Password)
	}
	name := strings.TrimSpace(body.Name)
	email := strings.ToLower(strings.TrimSpace(body.Email))
	wa := strings.TrimSpace(body.Whatsapp)
	if name == "" || email == "" || wa == "" || passHash == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Data pendaftaran belum lengkap."})
		return
	}
	ctx := c.Request.Context()
	if _, err := h.Store.FindUserByEmail(ctx, email); err == nil {
		c.JSON(http.StatusConflict, gin.H{"error": "Email ini sudah terdaftar. Silakan masuk."})
		return
	}

	otp := fmt.Sprintf("%06d", 100000+rand.Intn(900000))
	if err := h.Store.FS.SetDoc(ctx, "register_otps", email, map[string]any{
		"name":         name,
		"email":        email,
		"whatsapp":     wa,
		"passwordHash": passHash,
		"otpHash":      services.SHA256Hex(otp),
		"expiresAt":    time.Now().Add(5 * time.Minute).UTC().Format(time.RFC3339Nano),
		"used":         false,
		"createdAt":    services.NowISO(),
	}); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal membuat OTP pendaftaran: " + err.Error()})
		return
	}

	if services.MailConfigured(h.Store.Cfg) {
		go func() {
			_ = services.SendPlainEmail(
				h.Store.Cfg,
				email,
				"Kode OTP Pendaftaran TMII Tiket",
				fmt.Sprintf("Halo %s,\n\nKode OTP verifikasi pendaftaran TMII Tiket Anda adalah: %s\nBerlaku selama 5 menit.", name, otp),
				fmt.Sprintf("<p>Halo %s,</p><p>Kode OTP verifikasi pendaftaran TMII Tiket Anda adalah:</p><h2 style=\"letter-spacing:4px\">%s</h2><p>Berlaku selama 5 menit.</p>", name, otp),
			)
		}()
		c.JSON(http.StatusOK, gin.H{"ok": true, "message": "Kode OTP verifikasi telah dikirim ke email kamu."})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"ok":      true,
		"message": "Mode simulasi email: masukkan kode OTP berikut.",
		"devOtp":  otp,
	})
}

func (h *Handler) VerifyRegisterOTP(c *gin.Context) {
	var body struct {
		Email string `json:"email"`
		OTP   string `json:"otp"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
		return
	}
	email := strings.ToLower(strings.TrimSpace(body.Email))
	otp := strings.TrimSpace(body.OTP)
	if email == "" || otp == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Email dan kode OTP wajib diisi."})
		return
	}

	ctx := c.Request.Context()
	doc, err := h.Store.FS.GetDoc(ctx, "register_otps", email)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Data pendaftaran tidak ditemukan. Silakan daftar ulang."})
		return
	}
	exp, _ := time.Parse(time.RFC3339Nano, services.Str(doc.Data["expiresAt"]))
	if services.Bool(doc.Data["used"]) || time.Now().After(exp) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Kode OTP sudah kedaluwarsa. Silakan daftar ulang."})
		return
	}
	if services.Str(doc.Data["otpHash"]) != services.SHA256Hex(otp) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Kode OTP tidak cocok."})
		return
	}

	doc.Data["used"] = true
	_ = h.Store.FS.SetDoc(ctx, "register_otps", email, doc.Data)

	newUser := map[string]any{
		"id":                 h.Store.NextUserID(ctx),
		"name":               services.Str(doc.Data["name"]),
		"email":              email,
		"whatsapp":           services.Str(doc.Data["whatsapp"]),
		"passwordHash":       services.Str(doc.Data["passwordHash"]),
		"role":               "user",
		"mustChangePassword": false,
		"emailVerified":      true,
		"createdAt":          services.NowISO(),
	}
	if err := h.Store.FS.SetDoc(ctx, "users", email, newUser); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal menyimpan akun ke Firestore: " + err.Error()})
		return
	}
	token, err := h.createSession(ctx, email)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal membuat sesi."})
		return
	}
	c.JSON(http.StatusCreated, gin.H{
		"token": token,
		"user":  h.Store.PublicUser(ctx, newUser),
	})
}

func (h *Handler) verifyTurnstile(token, ip string) bool {
	secret := h.Store.Cfg.TurnstileSecretKey
	if secret == "" || strings.TrimSpace(token) == "" {
		return false
	}
	form := url.Values{}
	form.Set("secret", secret)
	form.Set("response", token)
	if ip != "" {
		form.Set("remoteip", ip)
	}
	resp, err := (&http.Client{Timeout: 8 * time.Second}).PostForm("https://challenges.cloudflare.com/turnstile/v0/siteverify", form)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	var res struct {
		Success bool `json:"success"`
	}
	return json.NewDecoder(resp.Body).Decode(&res) == nil && res.Success
}

func (h *Handler) Login(c *gin.Context) {
	if !h.allowLoginAttempt(c.ClientIP()) {
		c.JSON(http.StatusTooManyRequests, gin.H{"error": "Terlalu banyak percobaan masuk. Tunggu 1 menit lalu coba lagi."})
		return
	}
	var body struct {
		Email          string `json:"email"`
		PasswordHash   string `json:"passwordHash"`
		Password       string `json:"password"`
		CaptchaID      string `json:"captchaId"`
		CaptchaAnswer  string `json:"captchaAnswer"`
		TurnstileToken string `json:"turnstileToken"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
		return
	}
	if h.Store.Cfg.TurnstileSecretKey != "" {
		if !h.verifyTurnstile(body.TurnstileToken, c.ClientIP()) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Verifikasi Cloudflare Turnstile gagal."})
			return
		}
	} else if !h.verifyCaptcha(body.CaptchaID, body.CaptchaAnswer) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Kode captcha salah atau sudah kedaluwarsa."})
		return
	}
	email := strings.ToLower(strings.TrimSpace(body.Email))
	passHash := strings.TrimSpace(body.PasswordHash)
	if passHash == "" && body.Password != "" {
		passHash = services.SHA256Hex(body.Password)
	}
	ctx := c.Request.Context()
	doc, err := h.Store.FindUserByEmail(ctx, email)
	if err != nil || !verifyPasswordHash(services.Str(doc.Data["passwordHash"]), passHash) {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Email atau kata sandi tidak cocok."})
		return
	}
	token, err := h.createSession(ctx, email)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal membuat sesi."})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"token": token,
		"user":  h.Store.PublicUser(ctx, doc.Data),
	})
}

func (h *Handler) Logout(c *gin.Context) {
	tok := bearerToken(c)
	if tok != "" {
		_ = h.Store.FS.DeleteDoc(c.Request.Context(), "sessions", tok)
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handler) Me(c *gin.Context) {
	user := h.AuthUser(c)
	if user == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Belum masuk."})
		return
	}
	c.JSON(http.StatusOK, gin.H{"user": h.Store.PublicUser(c.Request.Context(), user)})
}

func (h *Handler) ForgotPassword(c *gin.Context) {
	var body struct {
		Email string `json:"email"`
	}
	_ = c.ShouldBindJSON(&body)
	email := strings.ToLower(strings.TrimSpace(body.Email))
	ctx := c.Request.Context()
	if email != "" {
		if target, err := h.Store.FindUserByEmail(ctx, email); err == nil {
			role := services.Str(target.Data["role"])
			if role == "" || role == "user" {
				ip := c.ClientIP()
				hourAgo := time.Now().Add(-1 * time.Hour)
				recent := 0
				if docs, err := h.Store.FS.ListDocs(ctx, "password_resets"); err == nil {
					for _, d := range docs {
						created, err := time.Parse(time.RFC3339Nano, services.Str(d.Data["createdAt"]))
						if err == nil && created.After(hourAgo) && (services.Str(d.Data["email"]) == email || services.Str(d.Data["ip"]) == ip) {
							recent++
						}
					}
				}
				if recent < 3 {
					token := services.RandomHex(32)
					tokenHash := services.SHA256Hex(token)
					_ = h.Store.FS.SetDoc(ctx, "password_resets", tokenHash, map[string]any{
						"email":     email,
						"tokenHash": tokenHash,
						"expiresAt": time.Now().Add(15 * time.Minute).UTC().Format(time.RFC3339Nano),
						"usedAt":    nil,
						"ip":        ip,
						"createdAt": services.NowISO(),
					})
					link := fmt.Sprintf("%s/reset-password?token=%s", h.Store.Cfg.FrontendURL, token)
					if services.MailConfigured(h.Store.Cfg) {
						name := services.Str(target.Data["name"])
						go func() {
							_ = services.SendPlainEmail(
								h.Store.Cfg,
								email,
								"Reset kata sandi TMII Tiket",
								fmt.Sprintf("Halo %s,\n\nKlik tautan ini untuk membuat kata sandi baru (berlaku 15 menit, hanya bisa dipakai sekali):\n%s\n\nKalau kamu tidak merasa meminta reset, abaikan email ini.", name, link),
								fmt.Sprintf("<p>Halo %s,</p><p>Klik tautan ini untuk membuat kata sandi baru (berlaku 15 menit, hanya bisa dipakai sekali):</p><p><a href=%q>%s</a></p><p>Kalau kamu tidak merasa meminta reset, abaikan email ini.</p>", name, link, link),
							)
						}()
					} else {
						log.Printf("[simulasi email] Tautan reset sandi untuk %s: %s", email, link)
					}
				}
			}
		}
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "message": "Jika email terdaftar, tautan reset telah dikirim."})
}

func (h *Handler) ResetPassword(c *gin.Context) {
	var body struct {
		Token        string `json:"token"`
		PasswordHash string `json:"passwordHash"`
		Password     string `json:"password"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
		return
	}
	passHash := strings.TrimSpace(body.PasswordHash)
	if passHash == "" && body.Password != "" {
		passHash = services.SHA256Hex(body.Password)
	}
	if body.Token == "" || passHash == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Tautan atau kata sandi baru belum lengkap."})
		return
	}
	ctx := c.Request.Context()
	tokenHash := services.SHA256Hex(body.Token)
	doc, err := h.Store.FS.GetDoc(ctx, "password_resets", tokenHash)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Tautan reset tidak berlaku atau sudah kedaluwarsa. Minta tautan baru ya."})
		return
	}
	exp, _ := time.Parse(time.RFC3339Nano, services.Str(doc.Data["expiresAt"]))
	if doc.Data["usedAt"] != nil || time.Now().After(exp) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Tautan reset tidak berlaku atau sudah kedaluwarsa. Minta tautan baru ya."})
		return
	}
	email := services.Str(doc.Data["email"])
	userDoc, err := h.Store.FindUserByEmail(ctx, email)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Pengguna tidak ditemukan."})
		return
	}
	userDoc.Data["passwordHash"] = passHash
	_ = h.Store.FS.SetDoc(ctx, "users", userDoc.ID, userDoc.Data)
	doc.Data["usedAt"] = services.NowISO()
	_ = h.Store.FS.SetDoc(ctx, "password_resets", doc.ID, doc.Data)
	h.deleteSessionsForEmail(ctx, email)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handler) ChangePassword(c *gin.Context) {
	user := h.AuthUser(c)
	if user == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Belum masuk."})
		return
	}
	var body struct {
		PasswordHash string `json:"passwordHash"`
		Password     string `json:"password"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
		return
	}
	passHash := strings.TrimSpace(body.PasswordHash)
	if passHash == "" && body.Password != "" {
		passHash = services.SHA256Hex(body.Password)
	}
	if passHash == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Kata sandi baru belum diisi."})
		return
	}
	ctx := c.Request.Context()
	email := services.Str(user["email"])
	userDoc, err := h.Store.FindUserByEmail(ctx, email)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Pengguna tidak ditemukan."})
		return
	}
	userDoc.Data["passwordHash"] = passHash
	userDoc.Data["mustChangePassword"] = false
	_ = h.Store.FS.SetDoc(ctx, "users", userDoc.ID, userDoc.Data)

	curTok := bearerToken(c)
	if docs, err := h.Store.FS.ListDocs(ctx, "sessions"); err == nil {
		for _, d := range docs {
			if strings.EqualFold(services.Str(d.Data["email"]), email) && d.ID != curTok {
				_ = h.Store.FS.DeleteDoc(ctx, "sessions", d.ID)
			}
		}
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}
