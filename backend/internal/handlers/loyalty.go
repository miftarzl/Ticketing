package handlers

import (
	"fmt"
	"math/rand"
	"net/http"
	"sort"
	"strings"

	"ticketing-backend/internal/services"

	"github.com/gin-gonic/gin"
)

func (h *Handler) ListLoyaltyRewards(c *gin.Context) {
	ctx := c.Request.Context()
	docs, err := h.Store.FS.ListDocs(ctx, "loyalty_rewards")
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memuat daftar hadiah loyalty."})
		return
	}
	rewards := make([]map[string]any, 0, len(docs))
	for _, d := range docs {
		if c.Query("all") != "1" && !services.Bool(d.Data["active"]) {
			continue
		}
		rewards = append(rewards, map[string]any{
			"id":          d.ID,
			"title":       services.Str(d.Data["title"]),
			"description": services.Str(d.Data["description"]),
			"pointsCost":  services.Int(d.Data["pointsCost"]),
			"image":       services.Str(d.Data["image"]),
			"active":      services.Bool(d.Data["active"]),
		})
	}
	sort.Slice(rewards, func(i, j int) bool {
		return services.Int(rewards[i]["pointsCost"]) < services.Int(rewards[j]["pointsCost"])
	})
	c.JSON(http.StatusOK, gin.H{"rewards": rewards})
}

func (h *Handler) ListMyRedemptions(c *gin.Context) {
	user := h.AuthUser(c)
	if user == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Belum masuk."})
		return
	}
	ctx := c.Request.Context()
	email := strings.ToLower(services.Str(user["email"]))
	docs, err := h.Store.FS.ListDocs(ctx, "loyalty_redemptions")
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memuat riwayat penukaran."})
		return
	}
	list := make([]map[string]any, 0)
	for _, d := range docs {
		if strings.EqualFold(services.Str(d.Data["email"]), email) {
			status := services.Str(d.Data["status"])
			if status == "" {
				status = "completed"
			}
			list = append(list, map[string]any{
				"id":             d.ID,
				"rewardId":       services.Str(d.Data["rewardId"]),
				"rewardTitle":    services.Str(d.Data["rewardTitle"]),
				"redemptionType": services.Str(d.Data["redemptionType"]),
				"pointsCost":     services.Int(d.Data["pointsCost"]),
				"amount":         services.Int(d.Data["amount"]),
				"voucherCode":    services.Str(d.Data["voucherCode"]),
				"partnerTxID":    services.Str(d.Data["partnerTxID"]),
				"idempotencyKey": services.Str(d.Data["idempotencyKey"]),
				"expiresInHours": services.Int(d.Data["expiresInHours"]),
				"status":         status,
				"createdAt":      services.Str(d.Data["createdAt"]),
			})
		}
	}
	sort.Slice(list, func(i, j int) bool {
		return services.Str(list[i]["createdAt"]) > services.Str(list[j]["createdAt"])
	})
	c.JSON(http.StatusOK, gin.H{
		"redemptions": list,
		"points":      h.Store.ComputeLoyaltyPoints(ctx, email),
	})
}

func (h *Handler) RedeemLoyaltyReward(c *gin.Context) {
	user := h.AuthUser(c)
	if user == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Silakan masuk dulu untuk menukar poin."})
		return
	}
	var body struct {
		RewardID string `json:"rewardId"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || strings.TrimSpace(body.RewardID) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Pilih hadiah yang ingin ditukar."})
		return
	}
	ctx := c.Request.Context()
	rewardDoc, err := h.Store.FS.GetDoc(ctx, "loyalty_rewards", strings.TrimSpace(body.RewardID))
	if err != nil || !services.Bool(rewardDoc.Data["active"]) {
		c.JSON(http.StatusNotFound, gin.H{"error": "Hadiah tidak tersedia."})
		return
	}
	cost := services.Int(rewardDoc.Data["pointsCost"])
	email := strings.ToLower(services.Str(user["email"]))
	avail := h.Store.ComputeLoyaltyPoints(ctx, email)
	if avail < cost {
		c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf("Poin kamu (%d) belum cukup untuk hadiah ini (%d poin).", avail, cost)})
		return
	}

	voucher := fmt.Sprintf("TMII-REW-%04d", 1000+rand.Intn(9000))
	redemption := map[string]any{
		"email":       email,
		"rewardId":    rewardDoc.ID,
		"rewardTitle": services.Str(rewardDoc.Data["title"]),
		"pointsCost":  cost,
		"voucherCode": voucher,
		"createdAt":   services.NowISO(),
	}
	if _, err := h.Store.FS.AddDoc(ctx, "loyalty_redemptions", redemption); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal menyimpan penukaran poin."})
		return
	}
	c.JSON(http.StatusCreated, gin.H{
		"redemption": redemption,
		"points":     h.Store.ComputeLoyaltyPoints(ctx, email),
	})
}

func (h *Handler) AdminCreateReward(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "roles.manage"); !ok {
		return
	}
	var body struct {
		Title       string `json:"title"`
		Description string `json:"description"`
		PointsCost  int    `json:"pointsCost"`
		Active      *bool  `json:"active"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
		return
	}
	title := strings.TrimSpace(body.Title)
	if len(title) < 2 || body.PointsCost <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Nama hadiah dan jumlah poin (> 0) wajib diisi."})
		return
	}
	active := true
	if body.Active != nil {
		active = *body.Active
	}
	id := "rew-" + services.RandomHex(6)
	data := map[string]any{
		"id":          id,
		"title":       title,
		"description": strings.TrimSpace(body.Description),
		"pointsCost":  body.PointsCost,
		"active":      active,
		"createdAt":   services.NowISO(),
	}
	if err := h.Store.FS.SetDoc(c.Request.Context(), "loyalty_rewards", id, data); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal menambah hadiah."})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"reward": data})
}

func (h *Handler) AdminUpdateReward(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "roles.manage"); !ok {
		return
	}
	id := c.Param("id")
	ctx := c.Request.Context()
	doc, err := h.Store.FS.GetDoc(ctx, "loyalty_rewards", id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Hadiah tidak ditemukan."})
		return
	}
	var body struct {
		Title       *string `json:"title"`
		Description *string `json:"description"`
		PointsCost  *int    `json:"pointsCost"`
		Active      *bool   `json:"active"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
		return
	}
	if body.Title != nil && strings.TrimSpace(*body.Title) != "" {
		doc.Data["title"] = strings.TrimSpace(*body.Title)
	}
	if body.Description != nil {
		doc.Data["description"] = strings.TrimSpace(*body.Description)
	}
	if body.PointsCost != nil && *body.PointsCost > 0 {
		doc.Data["pointsCost"] = *body.PointsCost
	}
	if body.Active != nil {
		doc.Data["active"] = *body.Active
	}
	_ = h.Store.FS.SetDoc(ctx, "loyalty_rewards", id, doc.Data)
	c.JSON(http.StatusOK, gin.H{"reward": doc.Data})
}

func (h *Handler) AdminDeleteReward(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "roles.manage"); !ok {
		return
	}
	if err := h.Store.FS.DeleteDoc(c.Request.Context(), "loyalty_rewards", c.Param("id")); err != nil {
		c.JSON(errToStatus(err), gin.H{"error": "Hadiah tidak ditemukan."})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}
