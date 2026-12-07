package handlers

import (
	"context"
	"net/http"

	"ticketing-backend/internal/catalog"
	"ticketing-backend/internal/services"

	"github.com/gin-gonic/gin"
)

func (h *Handler) getStockMap(ctx context.Context) map[string]int {
	stocks := map[string]int{}
	for _, t := range catalog.Tickets {
		if t.RequiresSlot {
			stocks[t.ID] = t.DefaultStock
		}
	}
	if h.Store.FS == nil {
		return stocks
	}
	doc, err := h.Store.FS.GetDoc(ctx, "settings", "rental_stocks")
	if err == nil && doc != nil {
		if m, ok := doc.Data["stocks"].(map[string]any); ok {
			for k, v := range m {
				if n := services.Int(v); n >= 0 {
					stocks[k] = n
				}
			}
		}
	}
	return stocks
}

func (h *Handler) bookedQtyBySlot(ctx context.Context, date string) map[string]map[string]int {
	booked := map[string]map[string]int{}
	if h.Store.FS == nil {
		return booked
	}
	docs, err := h.Store.FS.ListDocs(ctx, "orders")
	if err != nil {
		return booked
	}
	for _, d := range docs {
		if services.Str(d.Data["status"]) == "cancelled" {
			continue
		}
		if services.Str(d.Data["date"]) != date {
			continue
		}
		rawItems, _ := d.Data["items"].([]any)
		for _, ri := range rawItems {
			m, _ := ri.(map[string]any)
			id := services.Str(m["id"])
			slot := services.Str(m["timeSlot"])
			qty := services.Int(m["qty"])
			if id == "" || slot == "" || qty <= 0 {
				continue
			}
			if booked[id] == nil {
				booked[id] = map[string]int{}
			}
			booked[id][slot] += qty
		}
	}
	return booked
}

func (h *Handler) GetRentalAvailability(c *gin.Context) {
	date := c.Query("date")
	if date == "" {
		date = services.TodayJakarta()
	}
	ctx := c.Request.Context()
	stocks := h.getStockMap(ctx)
	booked := h.bookedQtyBySlot(ctx, date)

	availability := map[string]map[string]int{}
	for id, total := range stocks {
		availability[id] = map[string]int{}
		for _, slot := range catalog.TimeSlots {
			used := 0
			if booked[id] != nil {
				used = booked[id][slot]
			}
			rem := total - used
			if rem < 0 {
				rem = 0
			}
			availability[id][slot] = rem
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"date":         date,
		"timeSlots":    catalog.TimeSlots,
		"stocks":       stocks,
		"availability": availability,
	})
}

func (h *Handler) AdminGetStocks(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "dashboard"); !ok {
		return
	}
	stocks := h.getStockMap(c.Request.Context())
	items := make([]gin.H, 0)
	for _, t := range catalog.Tickets {
		if t.RequiresSlot {
			items = append(items, gin.H{
				"id":    t.ID,
				"name":  t.Name,
				"unit":  t.Unit,
				"price": t.Price,
				"stock": stocks[t.ID],
			})
		}
	}
	c.JSON(http.StatusOK, gin.H{"items": items, "stocks": stocks})
}

func (h *Handler) AdminUpdateStocks(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "orders.update"); !ok {
		return
	}
	var body struct {
		Stocks map[string]int `json:"stocks"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || body.Stocks == nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Data stok tidak valid."})
		return
	}
	ctx := c.Request.Context()
	current := h.getStockMap(ctx)
	for id, qty := range body.Stocks {
		if t, ok := catalog.TicketByID(id); ok && t.RequiresSlot {
			if qty < 0 {
				qty = 0
			}
			current[id] = qty
		}
	}
	if err := h.Store.FS.SetDoc(ctx, "settings", "rental_stocks", map[string]any{
		"key":       "rental_stocks",
		"stocks":    current,
		"updatedAt": services.NowISO(),
	}); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal menyimpan stok ke Firestore."})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "stocks": current})
}
