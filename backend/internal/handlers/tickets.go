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
		Zone      string `json:"zone"`
	}
	_ = c.ShouldBindJSON(&body)
	zone := strings.TrimSpace(body.Zone)
	if zone == "" {
		zone = "tiket-masuk"
	}
	if allowed := services.Str(user["allowedZone"]); allowed != "" && allowed != zone {
		c.JSON(http.StatusForbidden, gin.H{"error": fmt.Sprintf("Akun scanner ini hanya diizinkan memindai di zona: %s.", allowed)})
		return
	}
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
			"zone":         zone,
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

	// Check entitlement: order must include the requested zone (or paket-keluarga for park/rides)
	entitled := false
	if orderData != nil {
		if rawItems, ok := orderData["items"].([]any); ok {
			for _, ri := range rawItems {
				m, _ := ri.(map[string]any)
				id := services.Str(m["id"])
				if id == zone {
					entitled = true
					break
				}
				var included []string
				for _, tk := range h.Store.GetEffectiveTickets(ctx) {
					if tk.ID == id {
						included = tk.IncludedItems
						break
					}
				}
				if len(included) > 0 {
					for _, inc := range included {
						if inc == zone {
							entitled = true
							break
						}
					}
					if entitled {
						break
					}
				} else if id == "paket-keluarga" && (zone == "tiket-masuk" || zone == "anjungan" || zone == "museum-indonesia" || zone == "kereta-gantung" || zone == "teater-keong-mas") {
					entitled = true
					break
				}
			}
		}
	}
	entitleDetail := ""
	if !entitled {
		entitleDetail = fmt.Sprintf("Pesanan ini tidak mencakup akses untuk %s", zone)
	}
	checks = append(checks, checkItem{
		Key:    "entitlement",
		Label:  "Tiket mencakup gerbang/wahana ini",
		Ok:     entitled,
		Detail: entitleDetail,
	})

	today := services.TodayJakarta()
	tStatus := services.Str(ticketDoc.Data["status"])
	if tStatus == "active" && orderData != nil && services.Str(orderData["date"]) < today {
		tStatus = "expired"
		ticketDoc.Data["status"] = "expired"
		_ = h.Store.FS.SetDoc(ctx, "tickets", ticketDoc.ID, ticketDoc.Data)
	}

	redeemedZones, _ := ticketDoc.Data["redeemedZones"].(map[string]any)
	if redeemedZones == nil {
		redeemedZones = map[string]any{}
	}
	_, alreadyInZone := redeemedZones[zone]
	statusOk := tStatus != "expired" && !alreadyInZone
	statusDetail := ""
	if !statusOk {
		if alreadyInZone {
			info, _ := redeemedZones[zone].(map[string]any)
			statusDetail = fmt.Sprintf("Sudah dipakai di %s pada %s oleh %s", zone, services.Str(info["at"]), services.Str(info["by"]))
		} else {
			statusDetail = "Status: " + tStatus
		}
	}
	checks = append(checks, checkItem{Key: "status", Label: "Belum pernah di-scan di gerbang/wahana ini", Ok: statusOk, Detail: statusDetail})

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

	redeemedZones[zone] = map[string]any{
		"at": services.NowISO(),
		"by": officerEmail,
	}
	err = h.Store.FS.UpdateIfUnchanged(ctx, "tickets", ticketDoc.ID, ticketDoc.UpdateTime, map[string]any{
		"redeemedZones": redeemedZones,
		"redeemedAt":    services.NowISO(),
		"redeemedBy":    officerEmail,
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

func (h *Handler) OfflineTicketManifest(c *gin.Context) {
	ctx := c.Request.Context()
	user := h.AuthUser(c)
	if !h.Store.HasPerm(ctx, user, "scan") {
		c.JSON(http.StatusForbidden, gin.H{"error": "Data tiket offline hanya untuk petugas yang berizin memindai."})
		return
	}
	if h.Store.FS == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "Database tiket sedang tidak tersedia."})
		return
	}

	visitDate := strings.TrimSpace(c.Query("date"))
	parsedDate, err := time.Parse("2006-01-02", visitDate)
	if err != nil || parsedDate.Format("2006-01-02") != visitDate || visitDate != services.TodayJakarta() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Data offline hanya dapat disiapkan untuk tanggal kunjungan hari ini."})
		return
	}

	orders, err := h.Store.FS.ListDocs(ctx, "orders")
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memuat pesanan untuk pemindaian offline."})
		return
	}
	paidOrders := make(map[string]map[string]any, len(orders))
	for _, order := range orders {
		if services.Str(order.Data["status"]) == "paid" && services.Str(order.Data["date"]) == visitDate {
			paidOrders[order.ID] = order.Data
		}
	}

	tickets, err := h.Store.FS.ListDocs(ctx, "tickets")
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memuat tiket untuk pemindaian offline."})
		return
	}
	entries := make([]map[string]any, 0)
	for _, ticket := range tickets {
		orderCode := services.Str(ticket.Data["orderCode"])
		if services.Str(ticket.Data["status"]) != "active" || paidOrders[orderCode] == nil {
			continue
		}
		ticketID := services.Str(ticket.Data["id"])
		if ticketID == "" {
			ticketID = ticket.ID
		}
		entries = append(entries, map[string]any{
			"ticketId":  ticketID,
			"orderCode": orderCode,
			"scanCode":  services.Str(ticket.Data["scanCode"]),
		})
	}

	generatedAt := time.Now().UTC()
	expiresAt := generatedAt.Add(72 * time.Hour)
	manifest := map[string]any{
		"date":        visitDate,
		"generatedAt": generatedAt.Format(time.RFC3339Nano),
		"expiresAt":   expiresAt.Format(time.RFC3339Nano),
		"tickets":     entries,
	}
	token, err := services.SignPayload(h.Store.TicketSecret, manifest)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal menandatangani data tiket offline."})
		return
	}
	c.JSON(http.StatusOK, gin.H{"manifest": manifest, "signature": token})
}

func (h *Handler) SyncOfflineScans(c *gin.Context) {
	ctx := c.Request.Context()
	user := h.AuthUser(c)
	if !h.Store.HasPerm(ctx, user, "scan") {
		c.JSON(http.StatusForbidden, gin.H{"error": "Sinkronisasi hanya untuk petugas yang berizin memindai."})
		return
	}
	if h.Store.FS == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "Database tiket sedang tidak tersedia."})
		return
	}

	var body struct {
		Manifest  string `json:"manifest"`
		ScannerID string `json:"scannerId"`
		Scans     []struct {
			ScanID    string `json:"scanId"`
			TicketID  string `json:"ticketId"`
			ScannedAt string `json:"scannedAt"`
			QRToken   string `json:"qrToken"`
			ScannerID string `json:"scannerId"`
		} `json:"scans"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || len(body.Scans) == 0 || len(body.Scans) > 30 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Permintaan sinkronisasi tidak valid (maksimal 30 tiket per kiriman)."})
		return
	}

	manifest, validManifest := services.VerifyToken(h.Store.TicketSecret, body.Manifest)
	if !validManifest {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Tanda tangan data tiket offline tidak valid."})
		return
	}
	visitDate := services.Str(manifest["date"])
	generatedAt, generatedErr := time.Parse(time.RFC3339Nano, services.Str(manifest["generatedAt"]))
	expiresAt, expiresErr := time.Parse(time.RFC3339Nano, services.Str(manifest["expiresAt"]))
	now := time.Now()
	if generatedErr != nil || expiresErr != nil || visitDate == "" || now.After(expiresAt) || generatedAt.After(now.Add(5*time.Minute)) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Data tiket offline sudah kedaluwarsa atau tidak valid. Sinkronkan ulang saat online."})
		return
	}

	manifestEntries, ok := manifest["tickets"].([]any)
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Daftar tiket pada data offline tidak valid."})
		return
	}
	allowedTickets := make(map[string]bool, len(manifestEntries))
	for _, rawEntry := range manifestEntries {
		entry, ok := rawEntry.(map[string]any)
		if ok {
			id := services.Str(entry["ticketId"])
			if id != "" {
				allowedTickets[id] = true
			}
		}
	}

	scannerID := strings.TrimSpace(body.ScannerID)
	if scannerID == "" {
		scannerID = "web"
	}
	if len(scannerID) > 40 {
		scannerID = scannerID[:40]
	}
	officerEmail := services.Str(user["email"])

	h.scanMu.Lock()
	recent := make([]time.Time, 0, len(h.scanAttempts[officerEmail])+len(body.Scans))
	for _, scanned := range h.scanAttempts[officerEmail] {
		if now.Sub(scanned) < time.Minute {
			recent = append(recent, scanned)
		}
	}
	if len(recent)+len(body.Scans) > 30 {
		h.scanMu.Unlock()
		c.JSON(http.StatusTooManyRequests, gin.H{"error": "Batas sinkronisasi 30 tiket per menit tercapai. Coba lagi sebentar."})
		return
	}
	for range body.Scans {
		recent = append(recent, now)
	}
	h.scanAttempts[officerEmail] = recent
	h.scanMu.Unlock()

	results := make([]gin.H, 0, len(body.Scans))
	for _, scan := range body.Scans {
		result := gin.H{
			"scanId":    scan.ScanID,
			"ticketId":  scan.TicketID,
			"scannedAt": scan.ScannedAt,
			"visitDate": visitDate,
			"ok":        false,
		}
		reason := ""
		scanScannerID := strings.TrimSpace(scan.ScannerID)
		if scanScannerID == "" {
			scanScannerID = scannerID
		}
		if len(scanScannerID) > 40 {
			scanScannerID = scanScannerID[:40]
		}
		scannedAt, timeErr := time.Parse(time.RFC3339Nano, scan.ScannedAt)
		if !allowedTickets[scan.TicketID] {
			reason = "Tiket tidak ada pada data offline yang ditandatangani."
		} else if scan.ScanID == "" || len(scan.ScanID) > 128 {
			reason = "ID pemindaian offline tidak valid."
		} else if timeErr != nil || scannedAt.Before(generatedAt) || scannedAt.After(now.Add(5*time.Minute)) ||
			scannedAt.In(time.FixedZone("WIB", 7*3600)).Format("2006-01-02") != visitDate {
			reason = "Waktu pemindaian tidak cocok dengan tanggal kunjungan."
		} else if strings.TrimSpace(scan.QRToken) != "" && !validOfflineQR(h.Store.TicketSecret, scan.QRToken, scan.TicketID, visitDate, scannedAt) {
			reason = "Tanda tangan atau waktu QR tiket tidak valid."
		} else if h.Store.FS == nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{"error": "Database tiket sedang tidak tersedia."})
			return
		} else {
			ticketDoc, err := h.Store.FS.GetDoc(ctx, "tickets", scan.TicketID)
			if err != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memeriksa tiket saat sinkronisasi."})
				return
			}
			orderCode := services.Str(ticketDoc.Data["orderCode"])
			orderDoc, err := h.Store.FS.GetDoc(ctx, "orders", orderCode)
			if err != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memeriksa pesanan saat sinkronisasi."})
				return
			}
			switch {
			case services.Str(ticketDoc.Data["status"]) == "redeemed" &&
				services.Str(ticketDoc.Data["offlineScanId"]) == scan.ScanID:
				result["ok"] = true
				result["message"] = "Check-in offline sebelumnya sudah tersinkron."
			case services.Str(ticketDoc.Data["status"]) != "active":
				reason = "Tiket sudah digunakan atau tidak lagi aktif."
			case services.Str(orderDoc.Data["status"]) != "paid":
				reason = "Pesanan belum dibayar."
			case services.Str(orderDoc.Data["date"]) != visitDate:
				reason = "Tanggal pesanan tidak cocok dengan data offline."
			default:
				err = h.Store.FS.UpdateIfUnchanged(ctx, "tickets", ticketDoc.ID, ticketDoc.UpdateTime, map[string]any{
					"status":        "redeemed",
					"redeemedAt":    scannedAt.UTC().Format(time.RFC3339Nano),
					"redeemedBy":    officerEmail,
					"offlineScanId": scan.ScanID,
				})
				if err == firestore.ErrConflict {
					reason = "Tiket sudah digunakan oleh pemindai lain."
				} else if err != nil {
					c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal menyimpan check-in offline."})
					return
				} else {
					result["ok"] = true
					result["message"] = "Check-in offline berhasil disinkronkan."
				}
			}
			result["orderCode"] = orderCode
		}

		if reason != "" {
			result["message"] = reason
		}
		logTime := services.NowISO()
		if timeErr == nil {
			logTime = scannedAt.UTC().Format(time.RFC3339Nano)
		}
		resultOK, _ := result["ok"].(bool)
		resultStatus := "rejected"
		if resultOK {
			resultStatus = "success"
		}
		_, logErr := h.Store.FS.AddDoc(ctx, "scan_logs", map[string]any{
			"ticketId":     scan.TicketID,
			"orderCode":    result["orderCode"],
			"result":       resultStatus,
			"reason":       reason,
			"scannerId":    scanScannerID,
			"officerEmail": officerEmail,
			"createdAt":    logTime,
			"syncedAt":     services.NowISO(),
			"offline":      true,
		})
		if logErr != nil {
			result["warning"] = "Hasil check-in diproses, tetapi log pemindaian gagal disimpan."
		}
		results = append(results, result)
	}
	c.JSON(http.StatusOK, gin.H{"results": results})
}

func validOfflineQR(secret, token, ticketID, visitDate string, scannedAt time.Time) bool {
	payload, ok := services.VerifyToken(secret, token)
	if !ok || services.Str(payload["tid"]) != ticketID || services.Str(payload["date"]) != visitDate {
		return false
	}
	stepValue, ok := payload["step"]
	if !ok {
		return true
	}
	if stepValue == nil {
		return false
	}
	step := int64(services.Int(stepValue))
	if value, ok := stepValue.(float64); ok {
		step = int64(value)
	}
	scanStep := scannedAt.Unix() / 30
	return step == scanStep || step == scanStep-1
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

func orderVisitors(order map[string]any) int {
	v := services.Int(order["adults"]) + services.Int(order["children"])
	if v <= 0 {
		return 1
	}
	return v
}

func orderIncludesZone(order map[string]any, zone string) bool {
	rawItems, ok := order["items"].([]any)
	if !ok {
		return false
	}
	for _, ri := range rawItems {
		m, _ := ri.(map[string]any)
		id := services.Str(m["id"])
		if id == zone {
			return true
		}
		if id == "paket-keluarga" && (zone == "tiket-masuk" || zone == "anjungan" || zone == "museum-indonesia" || zone == "kereta-gantung" || zone == "teater-keong-mas") {
			return true
		}
	}
	return false
}

func (h *Handler) ScannerZoneSummary(c *gin.Context) {
	ctx := c.Request.Context()
	user := h.AuthUser(c)
	if !h.Store.HasPerm(ctx, user, "scan") {
		c.JSON(http.StatusForbidden, gin.H{"error": "Akses ditolak."})
		return
	}
	zone := strings.TrimSpace(c.Query("zone"))
	if allowed := services.Str(user["allowedZone"]); allowed != "" {
		zone = allowed
	}
	if zone == "" {
		zone = "tiket-masuk"
	}

	today := services.TodayJakarta()
	ordersDocs, _ := h.Store.FS.ListDocs(ctx, "orders")
	orderMap := make(map[string]map[string]any, len(ordersDocs))
	expectedToday := 0
	for _, d := range ordersDocs {
		orderMap[d.ID] = d.Data
		if services.Str(d.Data["status"]) == "paid" && services.Str(d.Data["date"]) == today && orderIncludesZone(d.Data, zone) {
			expectedToday += orderVisitors(d.Data)
		}
	}

	ticketsDocs, _ := h.Store.FS.ListDocs(ctx, "tickets")
	scannedToday := 0
	for _, td := range ticketsDocs {
		rz, _ := td.Data["redeemedZones"].(map[string]any)
		if info, ok := rz[zone].(map[string]any); ok {
			if day, ok := dayKeyJakarta(services.Str(info["at"])); ok && day == today {
				if ord, exists := orderMap[services.Str(td.Data["orderCode"])]; exists {
					scannedToday += orderVisitors(ord)
				} else {
					scannedToday++
				}
			}
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"zone":          zone,
		"date":          today,
		"scannedToday":  scannedToday,
		"expectedToday": expectedToday,
	})
}
