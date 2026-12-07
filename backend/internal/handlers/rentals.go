package handlers

import (
	"context"
	"net/http"

	"ticketing-backend/internal/catalog"
	"ticketing-backend/internal/services"

	"github.com/gin-gonic/gin"
)

func (h *Handler) getSlotStockMap(ctx context.Context) map[string]map[string]int {
	result := map[string]map[string]int{}
	for _, t := range catalog.Tickets {
		if !t.RequiresSlot {
			continue
		}
		result[t.ID] = map[string]int{}
		for _, slot := range catalog.TimeSlots {
			result[t.ID][slot] = t.DefaultStock
		}
	}
	if h.Store.FS == nil {
		return result
	}
	doc, err := h.Store.FS.GetDoc(ctx, "settings", "rental_stocks")
	if err != nil || doc == nil {
		return result
	}
	// Legacy flat stocks fallback
	if flat, ok := doc.Data["stocks"].(map[string]any); ok {
		for id, v := range flat {
			if result[id] == nil {
				continue
			}
			if n := services.Int(v); n >= 0 {
				for _, slot := range catalog.TimeSlots {
					result[id][slot] = n
				}
			}
		}
	}
	// Per-hour slotStocks override
	if bySlot, ok := doc.Data["slotStocks"].(map[string]any); ok {
		for id, rawSlots := range bySlot {
			if result[id] == nil {
				continue
			}
			if sm, ok := rawSlots.(map[string]any); ok {
				for slot, v := range sm {
					if n := services.Int(v); n >= 0 {
						result[id][slot] = n
					}
				}
			}
		}
	}
	return result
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
	slotStocks := h.getSlotStockMap(ctx)
	booked := h.bookedQtyBySlot(ctx, date)

	availability := map[string]map[string]int{}
	for id, slots := range slotStocks {
		availability[id] = map[string]int{}
		for _, slot := range catalog.TimeSlots {
			used := 0
			if booked[id] != nil {
				used = booked[id][slot]
			}
			rem := slots[slot] - used
			if rem < 0 {
				rem = 0
			}
			availability[id][slot] = rem
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"date":         date,
		"timeSlots":    catalog.TimeSlots,
		"slotStocks":   slotStocks,
		"availability": availability,
	})
}

func (h *Handler) AdminGetStocks(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "dashboard"); !ok {
		return
	}
	slotStocks := h.getSlotStockMap(c.Request.Context())
	items := make([]gin.H, 0)
	for _, t := range catalog.Tickets {
		if t.RequiresSlot {
			items = append(items, gin.H{
				"id":         t.ID,
				"name":       t.Name,
				"unit":       t.Unit,
				"price":      t.Price,
				"slotStocks": slotStocks[t.ID],
			})
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"timeSlots":  catalog.TimeSlots,
		"items":      items,
		"slotStocks": slotStocks,
	})
}

func (h *Handler) AdminUpdateStocks(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "orders.update"); !ok {
		return
	}
	var body struct {
		SlotStocks map[string]map[string]int `json:"slotStocks"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || body.SlotStocks == nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Data stok per jam tidak valid."})
		return
	}
	ctx := c.Request.Context()
	current := h.getSlotStockMap(ctx)
	for id, slots := range body.SlotStocks {
		if t, ok := catalog.TicketByID(id); ok && t.RequiresSlot {
			if current[id] == nil {
				current[id] = map[string]int{}
			}
			for slot, qty := range slots {
				if qty < 0 {
					qty = 0
				}
				current[id][slot] = qty
			}
		}
	}
	if err := h.Store.FS.SetDoc(ctx, "settings", "rental_stocks", map[string]any{
		"key":        "rental_stocks",
		"slotStocks": current,
		"updatedAt":  services.NowISO(),
	}); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal menyimpan stok ke Firestore."})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "slotStocks": current})
}
