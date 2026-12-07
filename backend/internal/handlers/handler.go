package handlers

import (
	"context"
	"crypto/subtle"
	"net/http"
	"strings"
	"sync"
	"time"

	"ticketing-backend/internal/firestore"
	"ticketing-backend/internal/services"

	"github.com/gin-gonic/gin"
)

type Handler struct {
	Store *services.Store

	scanMu       sync.Mutex
	scanAttempts map[string][]time.Time

	secMu         sync.Mutex
	captchas      map[string]captchaEntry
	loginAttempts map[string][]time.Time
}

type captchaEntry struct {
	Answer    string
	ExpiresAt time.Time
}

func NewHandler(store *services.Store) *Handler {
	return &Handler{
		Store:         store,
		scanAttempts:  make(map[string][]time.Time),
		captchas:      make(map[string]captchaEntry),
		loginAttempts: make(map[string][]time.Time),
	}
}

func bearerToken(c *gin.Context) string {
	h := c.GetHeader("Authorization")
	if strings.HasPrefix(strings.ToLower(h), "bearer ") {
		return strings.TrimSpace(h[7:])
	}
	return ""
}

func (h *Handler) AuthUser(c *gin.Context) map[string]any {
	tok := bearerToken(c)
	if tok == "" {
		return nil
	}
	ctx := c.Request.Context()
	sess, err := h.Store.FS.GetDoc(ctx, "sessions", tok)
	if err != nil {
		return nil
	}
	email := services.Str(sess.Data["email"])
	if email == "" {
		return nil
	}
	userDoc, err := h.Store.FindUserByEmail(ctx, email)
	if err != nil {
		return nil
	}
	return userDoc.Data
}

func (h *Handler) RequireAdminPerm(c *gin.Context, perm string) (map[string]any, bool) {
	user := h.AuthUser(c)
	if user == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Belum masuk."})
		return nil, false
	}
	ctx := c.Request.Context()
	if !h.Store.HasAnyAdminPerm(ctx, user) {
		c.JSON(http.StatusForbidden, gin.H{"error": "Akun ini tidak punya akses pengelola."})
		return nil, false
	}
	if perm != "" && !h.Store.HasPerm(ctx, user, perm) {
		c.JSON(http.StatusForbidden, gin.H{"error": "Peran kamu tidak punya izin: " + perm})
		return nil, false
	}
	return user, true
}

func (h *Handler) OrderAccess(c *gin.Context, order map[string]any, contactRaw string) (map[string]any, map[string]any, bool) {
	user := h.AuthUser(c)
	buyer, _ := order["buyer"].(map[string]any)
	buyerEmail := strings.ToLower(services.Str(buyer["email"]))
	buyerWA := services.Str(buyer["whatsapp"])
	ownerEmail := strings.ToLower(services.Str(order["ownerEmail"]))

	if user != nil {
		userEmail := strings.ToLower(services.Str(user["email"]))
		if ownerEmail == userEmail || buyerEmail == userEmail {
			return user, buyer, true
		}
	}
	contact := strings.ToLower(strings.TrimSpace(contactRaw))
	cleanContactWA := strings.NewReplacer(" ", "", "-", "").Replace(contact)
	cleanBuyerWA := strings.NewReplacer(" ", "", "-", "").Replace(buyerWA)
	ok := contact != "" && (buyerEmail == contact || cleanBuyerWA == cleanContactWA)
	return user, buyer, ok
}

func (h *Handler) deleteSessionsForEmail(ctx context.Context, email string) {
	docs, err := h.Store.FS.ListDocs(ctx, "sessions")
	if err != nil {
		return
	}
	for _, d := range docs {
		if strings.EqualFold(services.Str(d.Data["email"]), email) {
			_ = h.Store.FS.DeleteDoc(ctx, "sessions", d.ID)
		}
	}
}

func (h *Handler) createSession(ctx context.Context, email string) (string, error) {
	h.deleteSessionsForEmail(ctx, email)
	token := services.RandomHex(24)
	err := h.Store.FS.SetDoc(ctx, "sessions", token, map[string]any{
		"token":     token,
		"email":     strings.ToLower(email),
		"createdAt": services.NowISO(),
	})
	return token, err
}

func verifyPasswordHash(stored, incoming string) bool {
	if stored == "" || incoming == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(stored), []byte(incoming)) == 1
}

func errToStatus(err error) int {
	if err == firestore.ErrNotFound {
		return http.StatusNotFound
	}
	return http.StatusInternalServerError
}
