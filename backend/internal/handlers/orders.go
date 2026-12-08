package handlers

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"strings"
	"time"

	"ticketing-backend/internal/catalog"
	"ticketing-backend/internal/services"

	"github.com/gin-gonic/gin"
)

func (h *Handler) GetConfig(c *gin.Context) {
	cfg := h.Store.Cfg
	paymentsEnabled := cfg.MidtransServerKey != "" && cfg.MidtransClientKey != ""
	c.JSON(http.StatusOK, gin.H{
		"accountsEnabled":  cfg.AccountsEnabled,
		"serviceFee":       catalog.ServiceFee,
		"defaultVisitDate": catalog.DefaultVisitDate,
		"coordinates":      catalog.Coordinates,
		"payments": gin.H{
			"enabled":   paymentsEnabled,
			"provider":  "Midtrans sandbox",
			"clientKey": cfg.MidtransClientKey,
		},
		"turnstile": gin.H{
			"enabled": cfg.TurnstileSiteKey != "" && cfg.TurnstileSecretKey != "",
			"siteKey": cfg.TurnstileSiteKey,
		},
	})
}

func (h *Handler) GetCatalog(c *gin.Context) {
	ctx := c.Request.Context()
	c.JSON(http.StatusOK, gin.H{
		"tickets":          h.Store.GetEffectiveTickets(ctx),
		"wahana":           h.Store.GetEffectiveWahana(ctx),
		"paymentMethods":   catalog.PaymentMethods,
		"timeSlots":        catalog.TimeSlots,
		"serviceFee":       catalog.ServiceFee,
		"defaultVisitDate": catalog.DefaultVisitDate,
		"coordinates":      catalog.Coordinates,
	})
}

func (h *Handler) ListMyOrders(c *gin.Context) {
	user := h.AuthUser(c)
	if user == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Belum masuk."})
		return
	}
	ctx := c.Request.Context()
	h.Store.ExpireStaleOrders(ctx)
	docs, err := h.Store.FS.ListDocs(ctx, "orders")
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memuat pesanan."})
		return
	}
	userEmail := strings.ToLower(services.Str(user["email"]))
	orders := make([]map[string]any, 0)
	for _, d := range docs {
		owner := strings.ToLower(services.Str(d.Data["ownerEmail"]))
		buyer, _ := d.Data["buyer"].(map[string]any)
		buyerEmail := strings.ToLower(services.Str(buyer["email"]))
		if owner == userEmail || buyerEmail == userEmail {
			orders = append(orders, h.Store.DecorateOrder(ctx, d.Data))
		}
	}
	services.SortOrdersDesc(orders)
	c.JSON(http.StatusOK, gin.H{"orders": orders})
}

func (h *Handler) RequestLookupOTP(c *gin.Context) {
	var body struct {
		Email string `json:"email"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid."})
		return
	}
	email := strings.ToLower(strings.TrimSpace(body.Email))
	if !strings.Contains(email, "@") {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Masukkan alamat email yang valid."})
		return
	}

	otp := fmt.Sprintf("%06d", 100000+rand.Intn(900000))
	ctx := c.Request.Context()
	_ = h.Store.FS.SetDoc(ctx, "lookup_otps", email, map[string]any{
		"email":     email,
		"otpHash":   services.SHA256Hex(otp),
		"expiresAt": time.Now().Add(5 * time.Minute).UTC().Format(time.RFC3339Nano),
		"used":      false,
		"createdAt": services.NowISO(),
	})

	if services.MailConfigured(h.Store.Cfg) {
		go func() {
			_ = services.SendPlainEmail(
				h.Store.Cfg,
				email,
				"Kode OTP Cek Pesanan TMII Tiket",
				fmt.Sprintf("Kode OTP Anda untuk melihat pesanan TMII Tiket adalah: %s\nBerlaku selama 5 menit.", otp),
				fmt.Sprintf("<p>Kode OTP Anda untuk melihat pesanan TMII Tiket adalah:</p><h2 style=\"letter-spacing:4px\">%s</h2><p>Berlaku selama 5 menit.</p>", otp),
			)
		}()
		c.JSON(http.StatusOK, gin.H{"ok": true, "message": "Kode OTP telah dikirim ke email kamu."})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"ok":      true,
		"message": "Mode simulasi email: gunakan kode OTP berikut.",
		"devOtp":  otp,
	})
}

func (h *Handler) VerifyLookupOTP(c *gin.Context) {
	var body struct {
		Email string `json:"email"`
		OTP   string `json:"otp"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid."})
		return
	}
	email := strings.ToLower(strings.TrimSpace(body.Email))
	otp := strings.TrimSpace(body.OTP)
	if email == "" || otp == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Email dan kode OTP wajib diisi."})
		return
	}

	ctx := c.Request.Context()
	doc, err := h.Store.FS.GetDoc(ctx, "lookup_otps", email)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Kode OTP tidak ditemukan. Minta kode baru ya."})
		return
	}
	exp, _ := time.Parse(time.RFC3339Nano, services.Str(doc.Data["expiresAt"]))
	if services.Bool(doc.Data["used"]) || time.Now().After(exp) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Kode OTP sudah kedaluwarsa atau terpakai. Minta kode baru ya."})
		return
	}
	if services.Str(doc.Data["otpHash"]) != services.SHA256Hex(otp) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Kode OTP tidak cocok."})
		return
	}

	doc.Data["used"] = true
	_ = h.Store.FS.SetDoc(ctx, "lookup_otps", email, doc.Data)

	h.Store.ExpireStaleOrders(ctx)
	docs, err := h.Store.FS.ListDocs(ctx, "orders")
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memuat pesanan."})
		return
	}
	orders := make([]map[string]any, 0)
	for _, d := range docs {
		owner := strings.ToLower(services.Str(d.Data["ownerEmail"]))
		buyer, _ := d.Data["buyer"].(map[string]any)
		buyerEmail := strings.ToLower(services.Str(buyer["email"]))
		if owner == email || buyerEmail == email {
			orders = append(orders, h.Store.DecorateOrder(ctx, d.Data))
		}
	}
	services.SortOrdersDesc(orders)
	c.JSON(http.StatusOK, gin.H{"orders": orders})
}

func (h *Handler) LookupOrders(c *gin.Context) {
	ctx := c.Request.Context()
	h.Store.ExpireStaleOrders(ctx)
	contact := strings.ToLower(strings.TrimSpace(c.Query("contact")))
	code := strings.ToUpper(strings.TrimSpace(c.Query("code")))
	if contact == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Isi nomor WhatsApp atau email pemesan."})
		return
	}
	cleanContactWA := strings.NewReplacer(" ", "", "-", "").Replace(contact)

	docs, err := h.Store.FS.ListDocs(ctx, "orders")
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memuat pesanan."})
		return
	}

	orders := make([]map[string]any, 0)
	for _, d := range docs {
		if code != "" && !strings.EqualFold(d.ID, code) {
			continue
		}
		buyer, _ := d.Data["buyer"].(map[string]any)
		buyerEmail := strings.ToLower(services.Str(buyer["email"]))
		buyerWA := strings.NewReplacer(" ", "", "-", "").Replace(services.Str(buyer["whatsapp"]))
		if buyerEmail == contact || (cleanContactWA != "" && buyerWA == cleanContactWA) {
			orders = append(orders, h.Store.DecorateOrder(ctx, d.Data))
		}
	}
	if len(orders) == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "Pesanan tidak ditemukan."})
		return
	}
	services.SortOrdersDesc(orders)
	c.JSON(http.StatusOK, gin.H{"orders": orders})
}

func (h *Handler) CreateOrder(c *gin.Context) {
	ctx := c.Request.Context()
	h.Store.ExpireStaleOrders(ctx)
	user := h.AuthUser(c)

	var body struct {
		Date          string `json:"date"`
		Adults        int    `json:"adults"`
		Children      int    `json:"children"`
		PaymentMethod string `json:"paymentMethod"`
		Items         []struct {
			ID       string `json:"id"`
			Qty      int    `json:"qty"`
			TimeSlot string `json:"timeSlot"`
		} `json:"items"`
		Buyer struct {
			Name     string `json:"name"`
			Whatsapp string `json:"whatsapp"`
			Email    string `json:"email"`
		} `json:"buyer"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
		return
	}

	visitDate := strings.TrimSpace(body.Date)
	slotStocks := h.getSlotStockMap(ctx)
	booked := h.bookedQtyBySlot(ctx, visitDate)

	items := make([]map[string]any, 0)
	for _, it := range body.Items {
		t, ok := catalog.TicketByID(it.ID)
		if !ok || it.Qty <= 0 {
			continue
		}
		itemMap := map[string]any{"id": it.ID, "qty": it.Qty}
		if t.RequiresSlot {
			slot := strings.TrimSpace(it.TimeSlot)
			validSlot := false
			for _, s := range catalog.TimeSlots {
				if s == slot {
					validSlot = true
					break
				}
			}
			if !validSlot {
				c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf("Pilih jam main untuk %s.", t.Name)})
				return
			}
			used := 0
			if booked[it.ID] != nil {
				used = booked[it.ID][slot]
			}
			remaining := slotStocks[it.ID][slot] - used
			if it.Qty > remaining {
				if remaining < 0 {
					remaining = 0
				}
				c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf("Stok %s untuk jam %s tidak mencukupi (tersisa %d unit).", t.Name, slot, remaining)})
				return
			}
			itemMap["timeSlot"] = slot
		}
		items = append(items, itemMap)
	}
	if len(items) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Keranjang masih kosong."})
		return
	}

	buyerName := strings.TrimSpace(body.Buyer.Name)
	buyerWA := strings.TrimSpace(body.Buyer.Whatsapp)
	buyerEmail := strings.ToLower(strings.TrimSpace(body.Buyer.Email))
	if len(buyerName) < 2 || !strings.Contains(buyerEmail, "@") {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Data pemesan belum lengkap."})
		return
	}

	code := h.Store.MakeOrderCode(ctx)
	ownerEmail := buyerEmail
	if user != nil {
		ownerEmail = strings.ToLower(services.Str(user["email"]))
	}
	pm := strings.TrimSpace(body.PaymentMethod)
	if pm == "" {
		pm = "qris"
	}

	orderData := map[string]any{
		"code":       code,
		"ownerEmail": ownerEmail,
		"status":     "unpaid",
		"date":       strings.TrimSpace(body.Date),
		"adults":     body.Adults,
		"children":   body.Children,
		"items":      items,
		"buyer": map[string]any{
			"name":     buyerName,
			"whatsapp": buyerWA,
			"email":    buyerEmail,
		},
		"paymentMethod": pm,
		"serviceFee":    catalog.ServiceFee,
		"emailStatus":   "Belum dikirim, menunggu pembayaran",
		"isExample":     false,
		"createdAt":     services.NowISO(),
		"paidAt":        nil,
	}
	if err := h.Store.FS.SetDoc(ctx, "orders", code, orderData); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal membuat pesanan: " + err.Error()})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"order": h.Store.DecorateOrder(ctx, orderData)})
}

func (h *Handler) GetOrder(c *gin.Context) {
	ctx := c.Request.Context()
	h.Store.ExpireStaleOrders(ctx)
	code := strings.ToUpper(c.Param("code"))
	doc, err := h.Store.FS.GetDoc(ctx, "orders", code)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Pesanan tidak ditemukan."})
		return
	}
	_, _, ok := h.OrderAccess(c, doc.Data, c.Query("contact"))
	if !ok {
		c.JSON(http.StatusForbidden, gin.H{"error": "Kode atau kontak tidak cocok dengan pesanan ini."})
		return
	}
	c.JSON(http.StatusOK, gin.H{"order": h.Store.DecorateOrder(ctx, doc.Data)})
}

func (h *Handler) PayOrder(c *gin.Context) {
	ctx := c.Request.Context()
	h.Store.ExpireStaleOrders(ctx)
	code := strings.ToUpper(c.Param("code"))
	doc, err := h.Store.FS.GetDoc(ctx, "orders", code)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Pesanan tidak ditemukan."})
		return
	}
	var body struct {
		Contact string `json:"contact"`
	}
	_ = c.ShouldBindJSON(&body)
	_, _, ok := h.OrderAccess(c, doc.Data, body.Contact)
	if !ok {
		c.JSON(http.StatusForbidden, gin.H{"error": "Pesanan ini bukan milik kamu."})
		return
	}
	if services.Str(doc.Data["status"]) == "cancelled" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Pesanan ini sudah dibatalkan karena melewati batas waktu pembayaran 10 menit. Buat pesanan baru ya."})
		return
	}
	updated, err := h.Store.MarkOrderPaid(ctx, code, "")
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memperbarui status pembayaran."})
		return
	}
	c.JSON(http.StatusOK, gin.H{"order": updated})
}

func (h *Handler) CancelOrder(c *gin.Context) {
	ctx := c.Request.Context()
	code := strings.ToUpper(c.Param("code"))
	doc, err := h.Store.FS.GetDoc(ctx, "orders", code)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Pesanan tidak ditemukan."})
		return
	}
	var body struct {
		Contact string `json:"contact"`
	}
	_ = c.ShouldBindJSON(&body)
	_, _, ok := h.OrderAccess(c, doc.Data, body.Contact)
	if !ok {
		c.JSON(http.StatusForbidden, gin.H{"error": "Pesanan ini bukan milik kamu."})
		return
	}
	doc.Data["status"] = "cancelled"
	_ = h.Store.FS.SetDoc(ctx, "orders", code, doc.Data)
	c.JSON(http.StatusOK, gin.H{"order": h.Store.DecorateOrder(ctx, doc.Data)})
}

func (h *Handler) ResendEmail(c *gin.Context) {
	ctx := c.Request.Context()
	code := strings.ToUpper(c.Param("code"))
	doc, err := h.Store.FS.GetDoc(ctx, "orders", code)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Pesanan tidak ditemukan."})
		return
	}
	var body struct {
		Contact string `json:"contact"`
	}
	_ = c.ShouldBindJSON(&body)
	user, buyer, ok := h.OrderAccess(c, doc.Data, body.Contact)
	if !ok && !h.Store.HasPerm(ctx, user, "orders.update") {
		c.JSON(http.StatusForbidden, gin.H{"error": "Pesanan ini bukan milik kamu."})
		return
	}
	if services.Str(doc.Data["status"]) != "paid" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "E-tiket hanya dikirim untuk pesanan yang sudah dibayar."})
		return
	}
	if !services.MailConfigured(h.Store.Cfg) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Email belum diatur di server, jadi pengiriman masih simulasi. Atur TMII_MAIL_USER dan TMII_MAIL_PASS di backend/.env."})
		return
	}
	decorated := h.Store.DecorateOrder(ctx, doc.Data)
	email := services.Str(buyer["email"])
	if err := services.SendTicketEmail(h.Store.Cfg, decorated); err != nil {
		doc.Data["emailStatus"] = fmt.Sprintf("Gagal kirim ke %s: %s", email, err.Error())
	} else {
		doc.Data["emailStatus"] = fmt.Sprintf("Terkirim ke %s", email)
	}
	_ = h.Store.FS.SetDoc(ctx, "orders", code, doc.Data)
	c.JSON(http.StatusOK, gin.H{"order": h.Store.DecorateOrder(ctx, doc.Data)})
}

func (h *Handler) PaymentToken(c *gin.Context) {
	cfg := h.Store.Cfg
	if cfg.MidtransServerKey == "" || cfg.MidtransClientKey == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Payment gateway belum diatur di server."})
		return
	}
	ctx := c.Request.Context()
	h.Store.ExpireStaleOrders(ctx)
	code := strings.ToUpper(c.Param("code"))
	doc, err := h.Store.FS.GetDoc(ctx, "orders", code)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Pesanan tidak ditemukan."})
		return
	}
	var body struct {
		Contact string `json:"contact"`
	}
	_ = c.ShouldBindJSON(&body)
	_, buyer, ok := h.OrderAccess(c, doc.Data, body.Contact)
	if !ok {
		c.JSON(http.StatusForbidden, gin.H{"error": "Pesanan ini bukan milik kamu."})
		return
	}
	status := services.Str(doc.Data["status"])
	if status == "paid" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Pesanan ini sudah dibayar."})
		return
	}
	if status == "cancelled" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Pesanan ini sudah dibatalkan karena melewati batas waktu pembayaran 10 menit."})
		return
	}

	rawItems, _ := doc.Data["items"].([]any)
	itemDetails := make([]map[string]any, 0, len(rawItems)+1)
	grossAmount := 0
	for _, ri := range rawItems {
		m, _ := ri.(map[string]any)
		id := services.Str(m["id"])
		qty := services.Int(m["qty"])
		t, ok := catalog.TicketByID(id)
		price := 0
		name := id
		if ok {
			price = t.Price
			name = t.Name
		}
		if len(name) > 50 {
			name = name[:50]
		}
		grossAmount += price * qty
		itemDetails = append(itemDetails, map[string]any{
			"id":       id,
			"price":    price,
			"quantity": qty,
			"name":     name,
		})
	}
	fee := services.Int(doc.Data["serviceFee"])
	grossAmount += fee
	itemDetails = append(itemDetails, map[string]any{
		"id":       "biaya-layanan",
		"price":    fee,
		"quantity": 1,
		"name":     "Biaya layanan",
	})

	midOrderID := fmt.Sprintf("%s-%d", code, 1000+rand.Intn(9000))
	firstName := services.Str(buyer["name"])
	if len(firstName) > 50 {
		firstName = firstName[:50]
	}

	snapReq := map[string]any{
		"transaction_details": map[string]any{"order_id": midOrderID, "gross_amount": grossAmount},
		"item_details":        itemDetails,
		"customer_details": map[string]any{
			"first_name": firstName,
			"email":      services.Str(buyer["email"]),
			"phone":      services.Str(buyer["whatsapp"]),
		},
	}
	payloadBytes, _ := json.Marshal(snapReq)
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, cfg.MidtransSnapURL, bytes.NewReader(payloadBytes))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	authStr := base64.StdEncoding.EncodeToString([]byte(cfg.MidtransServerKey + ":"))
	req.Header.Set("Authorization", "Basic "+authStr)

	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": "Tidak bisa menghubungi Midtrans."})
		return
	}
	defer resp.Body.Close()
	respBytes, _ := io.ReadAll(resp.Body)
	var data map[string]any
	_ = json.Unmarshal(respBytes, &data)
	tok := services.Str(data["token"])
	if resp.StatusCode >= 400 || tok == "" {
		c.JSON(http.StatusBadGateway, gin.H{"error": fmt.Sprintf("Midtrans menolak (%d)", resp.StatusCode)})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"token":       tok,
		"redirectUrl": services.Str(data["redirect_url"]),
	})
}

func (h *Handler) MidtransNotification(c *gin.Context) {
	cfg := h.Store.Cfg
	if cfg.MidtransServerKey == "" {
		c.JSON(http.StatusOK, gin.H{"ok": true})
		return
	}
	var body map[string]any
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
		return
	}
	raw := services.Str(body["order_id"]) + services.Str(body["status_code"]) + services.Str(body["gross_amount"]) + cfg.MidtransServerKey
	if services.SHA512Hex(raw) != services.Str(body["signature_key"]) {
		c.JSON(http.StatusForbidden, gin.H{"error": "Tanda tangan notifikasi tidak cocok."})
		return
	}
	parts := strings.Split(services.Str(body["order_id"]), "-")
	if len(parts) >= 3 {
		code := strings.ToUpper(strings.Join(parts[:3], "-"))
		txStatus := services.Str(body["transaction_status"])
		fraud := services.Str(body["fraud_status"])
		if txStatus == "settlement" || (txStatus == "capture" && fraud != "challenge") {
			pType := services.Str(body["payment_type"])
			if pType == "" {
				pType = "online"
			}
			_, _ = h.Store.MarkOrderPaid(c.Request.Context(), code, "midtrans-"+pType)
		}
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handler) OrderQR(c *gin.Context) {
	ctx := c.Request.Context()
	code := strings.ToUpper(c.Param("code"))
	doc, err := h.Store.FS.GetDoc(ctx, "orders", code)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Pesanan tidak ditemukan."})
		return
	}
	_, _, ok := h.OrderAccess(c, doc.Data, c.Query("contact"))
	if !ok {
		c.JSON(http.StatusForbidden, gin.H{"error": "Pesanan ini bukan milik kamu."})
		return
	}
	ticket, err := h.Store.EnsureTicketForOrder(ctx, doc.Data)
	if err != nil || ticket == nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "E-tiket hanya untuk pesanan yang sudah dibayar."})
		return
	}
	nowSec := time.Now().Unix()
	step := nowSec / 30
	tok, err := services.SignPayload(h.Store.TicketSecret, h.Store.TicketPayload(doc.Data, ticket, &step))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal membuat token QR."})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"token":     tok,
		"refreshIn": 30 - (nowSec % 30),
	})
}
