package handlers

import (
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"ticketing-backend/internal/services"

	"github.com/gin-gonic/gin"
)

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
	newUser := map[string]any{
		"id":                 h.Store.NextUserID(ctx),
		"name":               name,
		"email":              email,
		"whatsapp":           wa,
		"passwordHash":       passHash,
		"role":               "user",
		"mustChangePassword": false,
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

func (h *Handler) Login(c *gin.Context) {
	var body struct {
		Email        string `json:"email"`
		PasswordHash string `json:"passwordHash"`
		Password     string `json:"password"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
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
					link := fmt.Sprintf("%s/reset-sandi?token=%s", h.Store.Cfg.FrontendURL, token)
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
