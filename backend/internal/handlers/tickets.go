package handlers

import (
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"

	"ticketing-backend/internal/firestore"
	"ticketing-backend/internal/services"

	"github.com/gin-gonic/gin"
)

func (h *Handler) ValidateTicket(c *gin.Context) {
	ctx := c.Request.Context()
	user := h.AuthUser(c)
	if !h.Store.HasPerm(ctx, user, "scan") {
		c.JSON(http.StatusForbidden, gin.H{"error": "Validasi tiket hanya untuk petugas yang berizin memindai."})
		return
	}
	officerEmail := services.Str(user["email"])

	// Rate limit: max 30 attempts per minute per officer
	now := time.Now()
	h.scanMu.Lock()
	recent := make([]time.Time, 0)
	for _, t := range h.scanAttempts[officerEmail] {
		if now.Sub(t) < time.Minute {
			recent = append(recent, t)
		}
	}
	if len(recent) >= 30 {
		h.scanMu.Unlock()
		_, _ = h.Store.FS.AddDoc(ctx, "scan_logs", map[string]any{
			"ticketId":     nil,
			"orderCode":    nil,
			"result":       "rejected",
			"reason":       "Terlalu banyak percobaan (rate limit)",
			"scannerId":    "",
			"officerEmail": officerEmail,
			"createdAt":    services.NowISO(),
		})
		c.JSON(http.StatusTooManyRequests, gin.H{"error": "Terlalu banyak percobaan pemindaian. Tunggu sebentar lalu coba lagi."})
		return
	}
	recent = append(recent, now)
	h.scanAttempts[officerEmail] = recent
	h.scanMu.Unlock()

	var body struct {
		Token     string `json:"token"`
		TicketID  string `json:"ticketId"`
		ScannerID string `json:"scannerId"`
	}
	_ = c.ShouldBindJSON(&body)
	scannerID := strings.TrimSpace(body.ScannerID)
	if scannerID == "" {
		scannerID = "web"
	}
	if len(scannerID) > 40 {
		scannerID = scannerID[:40]
	}

	type checkItem struct {
		Key    string `json:"key"`
		Label  string `json:"label"`
		Ok     bool   `json:"ok"`
		Detail string `json:"detail,omitempty"`
	}
	checks := make([]checkItem, 0, 5)

	logAndReply := func(ok bool, ticketDoc *firestore.Doc, orderData map[string]any) {
		var reasons []string
		for _, ch := range checks {
			if !ch.Ok {
				if ch.Detail != "" {
					reasons = append(reasons, ch.Detail)
				} else {
					reasons = append(reasons, ch.Label)
				}
			}
		}
		reasonStr := strings.Join(reasons, "; ")
		var tidVal any
		var codeVal any
		var ticketResp any
		if ticketDoc != nil {
			tidVal = services.Str(ticketDoc.Data["id"])
			codeVal = services.Str(ticketDoc.Data["orderCode"])
			ticketResp = gin.H{
				"id":        services.Str(ticketDoc.Data["id"]),
				"orderCode": services.Str(ticketDoc.Data["orderCode"]),
				"status":    services.Str(ticketDoc.Data["status"]),
			}
		}
		if orderData != nil {
			codeVal = services.Str(orderData["code"])
		}
		resultStr := "rejected"
		if ok {
			resultStr = "success"
		}
		_, _ = h.Store.FS.AddDoc(ctx, "scan_logs", map[string]any{
			"ticketId":     tidVal,
			"orderCode":    codeVal,
			"result":       resultStr,
			"reason":       reasonStr,
			"scannerId":    scannerID,
			"officerEmail": officerEmail,
			"createdAt":    services.NowISO(),
		})
		msg := "Tiket sah. Pengunjung boleh masuk."
		if !ok {
			msg = "Tiket ditolak: " + reasonStr
		}
		c.JSON(http.StatusOK, gin.H{
			"ok":      ok,
			"checks":  checks,
			"ticket":  ticketResp,
			"message": msg,
		})
	}

	var ticketDoc *firestore.Doc
	if strings.TrimSpace(body.Token) != "" {
		payload, validSig := services.VerifyToken(h.Store.TicketSecret, body.Token)
		checks = append(checks, checkItem{Key: "signature", Label: "Tanda tangan digital sah", Ok: validSig})
		if validSig {
			if stepVal, hasStep := payload["step"]; hasStep && stepVal != nil {
				stepNum := int64(services.Int(stepVal))
				if f, ok := stepVal.(float64); ok {
					stepNum = int64(f)
				}
				curStep := time.Now().Unix() / 30
				fresh := stepNum == curStep || stepNum == curStep-1
				checks = append(checks, checkItem{Key: "freshness", Label: "Kode QR masih segar (belum kedaluwarsa)", Ok: fresh})
			}
			tid := services.Str(payload["tid"])
			if tid != "" {
				if d, err := h.Store.FS.GetDoc(ctx, "tickets", tid); err == nil {
					ticketDoc = d
				}
			}
		}
	} else if strings.TrimSpace(body.TicketID) != "" {
		checks = append(checks, checkItem{Key: "signature", Label: "Pencarian manual berdasarkan ID tiket (tanpa tanda tangan)", Ok: true})
		key := strings.TrimSpace(body.TicketID)
		upperKey := strings.ToUpper(key)
		if d, err := h.Store.FS.GetDoc(ctx, "tickets", key); err == nil {
			ticketDoc = d
		} else if docs, err := h.Store.FS.ListDocs(ctx, "tickets"); err == nil {
			for i := range docs {
				if services.Str(docs[i].Data["id"]) == key || strings.ToUpper(services.Str(docs[i].Data["scanCode"])) == upperKey {
					ticketDoc = &docs[i]
					break
				}
			}
		}
	} else {
		checks = append(checks, checkItem{Key: "signature", Label: "Token atau ID tiket dikirim", Ok: false})
	}

	checks = append(checks, checkItem{Key: "exists", Label: "Tiket ditemukan di database", Ok: ticketDoc != nil})
	if ticketDoc == nil {
		logAndReply(false, nil, nil)
		return
	}

	orderCode := services.Str(ticketDoc.Data["orderCode"])
	orderDoc, err := h.Store.FS.GetDoc(ctx, "orders", orderCode)
	var orderData map[string]any
	if err == nil && orderDoc != nil {
		orderData = orderDoc.Data
	}
	checks = append(checks, checkItem{
		Key:   "paid",
		Label: "Pembayaran sudah lunas",
		Ok:    orderData != nil && services.Str(orderData["status"]) == "paid",
	})

	today := services.TodayJakarta()
	tStatus := services.Str(ticketDoc.Data["status"])
	if tStatus == "active" && orderData != nil && services.Str(orderData["date"]) < today {
		tStatus = "expired"
		ticketDoc.Data["status"] = "expired"
		_ = h.Store.FS.SetDoc(ctx, "tickets", ticketDoc.ID, ticketDoc.Data)
	}

	statusOk := tStatus == "active"
	statusDetail := ""
	if !statusOk {
		if tStatus == "redeemed" {
			redeemedAt := services.Str(ticketDoc.Data["redeemedAt"])
			redeemedBy := services.Str(ticketDoc.Data["redeemedBy"])
			if redeemedBy == "" {
				redeemedBy = "petugas"
			}
			atText := ""
			if redeemedAt != "" {
				atText = " pada " + redeemedAt
			}
			statusDetail = fmt.Sprintf("Sudah ditukarkan%s oleh %s", atText, redeemedBy)
		} else {
			statusDetail = "Status: " + tStatus
		}
	}
	checks = append(checks, checkItem{Key: "status", Label: "Status tiket masih aktif", Ok: statusOk, Detail: statusDetail})

	orderDate := ""
	if orderData != nil {
		orderDate = services.Str(orderData["date"])
	}
	dateOk := orderDate == today
	dateDetail := ""
	if !dateOk {
		dateDetail = fmt.Sprintf("Tanggal tiket %s, hari ini %s", orderDate, today)
	}
	checks = append(checks, checkItem{Key: "date", Label: "Tanggal kunjungan adalah hari ini", Ok: dateOk, Detail: dateDetail})

	for _, ch := range checks {
		if !ch.Ok {
			logAndReply(false, ticketDoc, orderData)
			return
		}
	}

	err = h.Store.FS.UpdateIfUnchanged(ctx, "tickets", ticketDoc.ID, ticketDoc.UpdateTime, map[string]any{
		"status":     "redeemed",
		"redeemedAt": services.NowISO(),
		"redeemedBy": officerEmail,
	})
	if err != nil {
		checks = append(checks, checkItem{Key: "race", Label: "Tiket belum ditukarkan petugas lain", Ok: false})
		latest, _ := h.Store.FS.GetDoc(ctx, "tickets", ticketDoc.ID)
		logAndReply(false, latest, orderData)
		return
	}

	updated, _ := h.Store.FS.GetDoc(ctx, "tickets", ticketDoc.ID)
	logAndReply(true, updated, orderData)
}

func (h *Handler) ListScanLogs(c *gin.Context) {
	ctx := c.Request.Context()
	user := h.AuthUser(c)
	if !h.Store.HasPerm(ctx, user, "logs") {
		c.JSON(http.StatusForbidden, gin.H{"error": "Log pemindaian hanya untuk pengelola yang berizin."})
		return
	}
	docs, err := h.Store.FS.ListDocs(ctx, "scan_logs")
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memuat log pemindaian."})
		return
	}
	sort.Slice(docs, func(i, j int) bool {
		return services.Str(docs[i].Data["createdAt"]) > services.Str(docs[j].Data["createdAt"])
	})
	if len(docs) > 50 {
		docs = docs[:50]
	}
	logs := make([]map[string]any, 0, len(docs))
	for _, d := range docs {
		created := services.Str(d.Data["createdAt"])
		logs = append(logs, map[string]any{
			"id":            d.ID,
			"ticketId":      d.Data["ticketId"],
			"orderCode":     d.Data["orderCode"],
			"result":        services.Str(d.Data["result"]),
			"reason":        services.Str(d.Data["reason"]),
			"scannerId":     services.Str(d.Data["scannerId"]),
			"officerEmail":  services.Str(d.Data["officerEmail"]),
			"createdAt":     created,
			"created_at":    created,
			"order_code":    d.Data["orderCode"],
			"scanner_id":    services.Str(d.Data["scannerId"]),
			"officer_email": services.Str(d.Data["officerEmail"]),
		})
	}
	c.JSON(http.StatusOK, gin.H{"logs": logs})
}
