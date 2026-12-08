package handlers

import (
	"fmt"
	"math"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"ticketing-backend/internal/catalog"
	"ticketing-backend/internal/services"

	"github.com/gin-gonic/gin"
)

var jakartaLocation = func() *time.Location {
	loc, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		return time.FixedZone("WIB", 7*3600)
	}
	return loc
}()

var monthShortID = []string{"", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"}

func dayKeyJakarta(ts string) (string, bool) {
	t, err := time.Parse(time.RFC3339Nano, ts)
	if err != nil {
		t, err = time.Parse(time.RFC3339, ts)
		if err != nil {
			return "", false
		}
	}
	return t.In(jakartaLocation).Format("2006-01-02"), true
}

func dayLabelID(dateKey string) string {
	t, err := time.Parse("2006-01-02", dateKey)
	if err != nil {
		return dateKey
	}
	return fmt.Sprintf("%d %s", t.Day(), monthShortID[t.Month()])
}

func monthLabelID(monthKey string) string {
	t, err := time.Parse("2006-01", monthKey)
	if err != nil {
		return monthKey
	}
	return fmt.Sprintf("%s %d", monthShortID[t.Month()], t.Year())
}

func mondayKeyOf(dateKey string) string {
	t, err := time.Parse("2006-01-02", dateKey)
	if err != nil {
		return dateKey
	}
	dow := (int(t.Weekday()) + 6) % 7
	return t.AddDate(0, 0, -dow).Format("2006-01-02")
}

func calcGrowth(cur, prev int) any {
	if prev <= 0 {
		return nil
	}
	return math.Round((float64(cur-prev)/float64(prev))*1000) / 10
}

type parsedPaidOrder struct {
	Code       string
	Items      []map[string]any
	ItemsTotal int
	Total      int
	PaidAt     string
}

func (h *Handler) paidOrdersParsed(c *gin.Context) []parsedPaidOrder {
	docs, err := h.Store.FS.ListDocs(c.Request.Context(), "orders")
	if err != nil {
		return nil
	}
	out := make([]parsedPaidOrder, 0)
	for _, d := range docs {
		if services.Str(d.Data["status"]) != "paid" {
			continue
		}
		paidAt := services.Str(d.Data["paidAt"])
		if paidAt == "" {
			paidAt = services.Str(d.Data["createdAt"])
		}
		if paidAt == "" {
			continue
		}
		rawItems, _ := d.Data["items"].([]any)
		items := make([]map[string]any, 0, len(rawItems))
		itemsTotal := 0
		for _, ri := range rawItems {
			m, _ := ri.(map[string]any)
			id := services.Str(m["id"])
			qty := services.Int(m["qty"])
			if t, ok := catalog.TicketByID(id); ok {
				itemsTotal += t.Price * qty
			}
			items = append(items, m)
		}
		fee := services.Int(d.Data["serviceFee"])
		out = append(out, parsedPaidOrder{
			Code:       d.ID,
			Items:      items,
			ItemsTotal: itemsTotal,
			Total:      itemsTotal + fee,
			PaidAt:     paidAt,
		})
	}
	return out
}

func (h *Handler) AdminStats(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "dashboard"); !ok {
		return
	}
	ctx := c.Request.Context()
	h.Store.ExpireStaleOrders(ctx)
	users, _ := h.Store.FS.ListDocs(ctx, "users")
	visitors, staff := 0, 0
	for _, u := range users {
		r := services.Str(u.Data["role"])
		if r == "" || r == "user" {
			visitors++
		} else {
			staff++
		}
	}
	orders, _ := h.Store.FS.ListDocs(ctx, "orders")
	paid, unpaid := 0, 0
	for _, o := range orders {
		switch services.Str(o.Data["status"]) {
		case "paid":
			paid++
		case "unpaid":
			unpaid++
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"stats": gin.H{
			"users":    len(users),
			"visitors": visitors,
			"staff":    staff,
			"orders":   len(orders),
			"paid":     paid,
			"unpaid":   unpaid,
		},
	})
}

func (h *Handler) AdminOverview(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "dashboard"); !ok {
		return
	}
	ctx := c.Request.Context()
	h.Store.ExpireStaleOrders(ctx)
	paid := h.paidOrdersParsed(c)
	ticketsSold := 0
	counts := map[string]int{}
	for _, o := range paid {
		for _, it := range o.Items {
			ticketsSold += services.Int(it["qty"])
		}
		if day, ok := dayKeyJakarta(o.PaidAt); ok {
			counts[day]++
		}
	}

	tickets, _ := h.Store.FS.ListDocs(ctx, "tickets")
	checkins := 0
	for _, t := range tickets {
		if services.Str(t.Data["status"]) == "redeemed" {
			checkins++
		}
	}

	nowJakarta := time.Now().In(jakartaLocation)
	dailyOrders := make([]gin.H, 0, 14)
	for i := 13; i >= 0; i-- {
		k := nowJakarta.AddDate(0, 0, -i).Format("2006-01-02")
		dailyOrders = append(dailyOrders, gin.H{
			"date":   k,
			"label":  dayLabelID(k),
			"orders": counts[k],
		})
	}

	logs, _ := h.Store.FS.ListDocs(ctx, "scan_logs")
	gateCounts := map[string]int{}
	for _, l := range logs {
		if services.Str(l.Data["result"]) == "success" {
			g := services.Str(l.Data["scannerId"])
			if g == "" {
				g = "Tidak dikenal"
			}
			gateCounts[g]++
		}
	}
	type gateStat struct {
		Gate  string `json:"gate"`
		Count int    `json:"count"`
	}
	gates := make([]gateStat, 0, len(gateCounts))
	for g, cnt := range gateCounts {
		gates = append(gates, gateStat{Gate: g, Count: cnt})
	}
	sort.Slice(gates, func(i, j int) bool { return gates[i].Count > gates[j].Count })
	if len(gates) > 8 {
		gates = gates[:8]
	}

	c.JSON(http.StatusOK, gin.H{
		"overview": gin.H{
			"ticketsSold": ticketsSold,
			"checkins":    checkins,
			"dailyOrders": dailyOrders,
			"gates":       gates,
		},
	})
}

func (h *Handler) AdminVisitors(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "dashboard"); !ok {
		return
	}
	ctx := c.Request.Context()
	today := services.TodayJakarta()
	ordersDocs, _ := h.Store.FS.ListDocs(ctx, "orders")
	ticketsDocs, _ := h.Store.FS.ListDocs(ctx, "tickets")

	orderMap := make(map[string]map[string]any, len(ordersDocs))
	expectedByZone := map[string]int{}
	for _, d := range ordersDocs {
		orderMap[d.ID] = d.Data
		if services.Str(d.Data["status"]) != "paid" || services.Str(d.Data["date"]) < today {
			continue
		}
		v := orderVisitors(d.Data)
		for _, t := range catalog.Tickets {
			if t.ID != "paket-keluarga" && orderIncludesZone(d.Data, t.ID) {
				expectedByZone[t.ID] += v
			}
		}
	}

	scannedTodayByZone := map[string]int{}
	dailyScanned := map[string]int{}
	for _, td := range ticketsDocs {
		ord := orderMap[services.Str(td.Data["orderCode"])]
		v := 1
		if ord != nil {
			v = orderVisitors(ord)
		}
		rz, _ := td.Data["redeemedZones"].(map[string]any)
		for zone, rawInfo := range rz {
			info, _ := rawInfo.(map[string]any)
			if day, ok := dayKeyJakarta(services.Str(info["at"])); ok {
				dailyScanned[day] += v
				if day == today {
					scannedTodayByZone[zone] += v
				}
			}
		}
	}

	zones := make([]gin.H, 0)
	for _, t := range catalog.Tickets {
		if t.ID == "paket-keluarga" {
			continue
		}
		zones = append(zones, gin.H{
			"id":            t.ID,
			"name":          t.Name,
			"scannedToday":  scannedTodayByZone[t.ID],
			"expectedTotal": expectedByZone[t.ID],
		})
	}

	nowJ := time.Now().In(jakartaLocation)
	daily := make([]gin.H, 0, 14)
	for i := 13; i >= 0; i-- {
		k := nowJ.AddDate(0, 0, -i).Format("2006-01-02")
		daily = append(daily, gin.H{
			"date":     k,
			"label":    dayLabelID(k),
			"visitors": dailyScanned[k],
		})
	}

	c.JSON(http.StatusOK, gin.H{
		"date":  today,
		"zones": zones,
		"daily": daily,
	})
}

func (h *Handler) AdminRevenue(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "revenue"); !ok {
		return
	}
	h.Store.ExpireStaleOrders(c.Request.Context())
	paid := h.paidOrdersParsed(c)

	type dayAgg struct {
		total  int
		orders int
	}
	byDay := map[string]dayAgg{}
	byMonth := map[string]int{}
	type itemAgg struct {
		ID       string `json:"id"`
		Name     string `json:"name"`
		Category string `json:"category"`
		Total    int    `json:"total"`
		Qty      int    `json:"qty"`
	}
	perItemMap := map[string]*itemAgg{}

	for _, o := range paid {
		day, ok := dayKeyJakarta(o.PaidAt)
		if !ok {
			continue
		}
		d := byDay[day]
		d.total += o.Total
		d.orders++
		byDay[day] = d
		byMonth[day[:7]] += o.Total
		for _, it := range o.Items {
			id := services.Str(it["id"])
			qty := services.Int(it["qty"])
			t, exists := catalog.TicketByID(id)
			if !exists {
				continue
			}
			agg, ok := perItemMap[id]
			if !ok {
				agg = &itemAgg{ID: id, Name: t.Name, Category: t.Category}
				perItemMap[id] = agg
			}
			agg.Total += t.Price * qty
			agg.Qty += qty
		}
	}

	nowJ := time.Now().In(jakartaLocation)
	todayKey := nowJ.Format("2006-01-02")
	yestKey := nowJ.AddDate(0, 0, -1).Format("2006-01-02")

	daily := make([]gin.H, 0, 30)
	for i := 29; i >= 0; i-- {
		k := nowJ.AddDate(0, 0, -i).Format("2006-01-02")
		d := byDay[k]
		daily = append(daily, gin.H{"date": k, "label": dayLabelID(k), "total": d.total, "orders": d.orders})
	}

	weeklyMap := map[string]int{}
	for day, d := range byDay {
		weeklyMap[mondayKeyOf(day)] += d.total
	}
	thisMonday := mondayKeyOf(todayKey)
	thisMondayT, _ := time.Parse("2006-01-02", thisMonday)
	prevMonday := thisMondayT.AddDate(0, 0, -7).Format("2006-01-02")
	weekly := make([]gin.H, 0, 8)
	for i := 7; i >= 0; i-- {
		k := thisMondayT.AddDate(0, 0, -7*i).Format("2006-01-02")
		weekly = append(weekly, gin.H{"weekStart": k, "label": dayLabelID(k), "total": weeklyMap[k]})
	}

	monthly := make([]gin.H, 0, 6)
	for i := 5; i >= 0; i-- {
		mTime := time.Date(nowJ.Year(), nowJ.Month(), 1, 0, 0, 0, 0, time.UTC).AddDate(0, -i, 0)
		k := mTime.Format("2006-01")
		monthly = append(monthly, gin.H{"month": k, "label": monthLabelID(k), "total": byMonth[k]})
	}
	thisMonth := todayKey[:7]
	prevMonth := time.Date(nowJ.Year(), nowJ.Month(), 1, 0, 0, 0, 0, time.UTC).AddDate(0, -1, 0).Format("2006-01")

	perItem := make([]itemAgg, 0, len(perItemMap))
	for _, v := range perItemMap {
		perItem = append(perItem, *v)
	}
	sort.Slice(perItem, func(i, j int) bool { return perItem[i].Total > perItem[j].Total })

	todayAgg := byDay[todayKey]
	yestAgg := byDay[yestKey]

	c.JSON(http.StatusOK, gin.H{
		"revenue": gin.H{
			"cards": gin.H{
				"today": gin.H{"total": todayAgg.total, "orders": todayAgg.orders, "growth": calcGrowth(todayAgg.total, yestAgg.total)},
				"week":  gin.H{"total": weeklyMap[thisMonday], "growth": calcGrowth(weeklyMap[thisMonday], weeklyMap[prevMonday])},
				"month": gin.H{"total": byMonth[thisMonth], "growth": calcGrowth(byMonth[thisMonth], byMonth[prevMonth])},
			},
			"daily":   daily,
			"weekly":  weekly,
			"monthly": monthly,
			"perItem": perItem,
		},
	})
}

func (h *Handler) AdminListUsers(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "users.read"); !ok {
		return
	}
	docs, err := h.Store.FS.ListDocs(c.Request.Context(), "users")
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memuat pengguna."})
		return
	}
	users := make([]map[string]any, 0, len(docs))
	for _, d := range docs {
		users = append(users, map[string]any{
			"id":          services.Int(d.Data["id"]),
			"name":        services.Str(d.Data["name"]),
			"email":       services.Str(d.Data["email"]),
			"whatsapp":    services.Str(d.Data["whatsapp"]),
			"role":        services.Str(d.Data["role"]),
			"allowedZone": services.Str(d.Data["allowedZone"]),
			"created_at":  services.Str(d.Data["createdAt"]),
			"createdAt":   services.Str(d.Data["createdAt"]),
		})
	}
	sort.Slice(users, func(i, j int) bool {
		return services.Str(users[i]["createdAt"]) < services.Str(users[j]["createdAt"])
	})
	c.JSON(http.StatusOK, gin.H{"users": users})
}

func (h *Handler) AdminCreateUser(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "users.create"); !ok {
		return
	}
	var body struct {
		Name         string `json:"name"`
		Email        string `json:"email"`
		Whatsapp     string `json:"whatsapp"`
		PasswordHash string `json:"passwordHash"`
		Password     string `json:"password"`
		Role         string `json:"role"`
		AllowedZone  string `json:"allowedZone"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
		return
	}
	name := strings.TrimSpace(body.Name)
	email := strings.ToLower(strings.TrimSpace(body.Email))
	wa := strings.TrimSpace(body.Whatsapp)
	passHash := strings.TrimSpace(body.PasswordHash)
	if passHash == "" && body.Password != "" {
		passHash = services.SHA256Hex(body.Password)
	}
	role := strings.TrimSpace(body.Role)
	if role == "" {
		role = "user"
	}
	if len(name) < 2 || !strings.Contains(email, "@") || passHash == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Nama, email, dan kata sandi akun baru belum lengkap."})
		return
	}
	ctx := c.Request.Context()
	roles := h.Store.GetRolesSnapshot(ctx)
	if _, ok := roles[role]; !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Peran yang dipilih tidak dikenal."})
		return
	}
	if _, err := h.Store.FindUserByEmail(ctx, email); err == nil {
		c.JSON(http.StatusConflict, gin.H{"error": "Email ini sudah terdaftar."})
		return
	}
	now := services.NowISO()
	id := h.Store.NextUserID(ctx)
	u := map[string]any{
		"id":                 id,
		"name":               name,
		"email":              email,
		"whatsapp":           wa,
		"passwordHash":       passHash,
		"role":               role,
		"allowedZone":        strings.TrimSpace(body.AllowedZone),
		"mustChangePassword": false,
		"createdAt":          now,
	}
	if err := h.Store.FS.SetDoc(ctx, "users", email, u); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal menambah pengguna."})
		return
	}
	c.JSON(http.StatusCreated, gin.H{
		"user": gin.H{"id": id, "name": name, "email": email, "whatsapp": wa, "role": role, "created_at": now, "createdAt": now},
	})
}

var emailRegexp = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)

func (h *Handler) AdminUpdateUser(c *gin.Context) {
	admin, ok := h.RequireAdminPerm(c, "users.update")
	if !ok {
		return
	}
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID pengguna tidak valid."})
		return
	}
	ctx := c.Request.Context()
	targetDoc, err := h.Store.FindUserByID(ctx, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Pengguna tidak ditemukan."})
		return
	}
	var body struct {
		Name        *string `json:"name"`
		Whatsapp    *string `json:"whatsapp"`
		Email       *string `json:"email"`
		Role        *string `json:"role"`
		AllowedZone *string `json:"allowedZone"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
		return
	}
	targetEmail := strings.ToLower(services.Str(targetDoc.Data["email"]))
	targetRole := services.Str(targetDoc.Data["role"])

	name := services.Str(targetDoc.Data["name"])
	if body.Name != nil {
		name = strings.TrimSpace(*body.Name)
	}
	wa := services.Str(targetDoc.Data["whatsapp"])
	if body.Whatsapp != nil {
		wa = strings.TrimSpace(*body.Whatsapp)
	}
	email := targetEmail
	if body.Email != nil {
		email = strings.ToLower(strings.TrimSpace(*body.Email))
	}
	if !emailRegexp.MatchString(email) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Format email tidak valid."})
		return
	}
	if email != targetEmail {
		if clash, err := h.Store.FindUserByEmail(ctx, email); err == nil && services.Int(clash.Data["id"]) != id {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Email itu sudah dipakai akun lain."})
			return
		}
	}
	role := targetRole
	if body.Role != nil {
		role = strings.TrimSpace(*body.Role)
	}
	roles := h.Store.GetRolesSnapshot(ctx)
	if _, exists := roles[role]; !exists {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Peran yang dipilih tidak dikenal."})
		return
	}
	if email != targetEmail && role == "user" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Email akun pengunjung tidak bisa diubah dari panel."})
		return
	}
	if strings.EqualFold(targetEmail, services.Str(admin["email"])) && role != targetRole {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Peran akun kamu sendiri tidak bisa diubah."})
		return
	}

	targetDoc.Data["name"] = name
	targetDoc.Data["whatsapp"] = wa
	targetDoc.Data["email"] = email
	targetDoc.Data["role"] = role
	if body.AllowedZone != nil {
		targetDoc.Data["allowedZone"] = strings.TrimSpace(*body.AllowedZone)
	}

	if email != targetEmail {
		_ = h.Store.FS.SetDoc(ctx, "users", email, targetDoc.Data)
		_ = h.Store.FS.DeleteDoc(ctx, "users", targetDoc.ID)
		h.deleteSessionsForEmail(ctx, targetEmail)
	} else {
		_ = h.Store.FS.SetDoc(ctx, "users", targetDoc.ID, targetDoc.Data)
	}

	c.JSON(http.StatusOK, gin.H{
		"user": gin.H{
			"id":         id,
			"name":       name,
			"email":      email,
			"whatsapp":   wa,
			"role":       role,
			"created_at": services.Str(targetDoc.Data["createdAt"]),
			"createdAt":  services.Str(targetDoc.Data["createdAt"]),
		},
	})
}

func (h *Handler) AdminResetUserPassword(c *gin.Context) {
	admin, ok := h.RequireAdminPerm(c, "users.update")
	if !ok {
		return
	}
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID pengguna tidak valid."})
		return
	}
	ctx := c.Request.Context()
	targetDoc, err := h.Store.FindUserByID(ctx, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Pengguna tidak ditemukan."})
		return
	}
	targetRole := services.Str(targetDoc.Data["role"])
	if targetRole == "" {
		targetRole = "user"
	}
	if targetRole != "user" && services.Str(admin["role"]) != "superadmin" {
		c.JSON(http.StatusForbidden, gin.H{"error": "Sandi akun pengelola hanya bisa direset oleh Super Admin."})
		return
	}
	var body struct {
		PasswordHash string `json:"passwordHash"`
		Password     string `json:"password"`
	}
	_ = c.ShouldBindJSON(&body)
	passHash := strings.TrimSpace(body.PasswordHash)
	if passHash == "" && body.Password != "" {
		passHash = services.SHA256Hex(body.Password)
	}
	if passHash == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Kata sandi sementara belum diisi."})
		return
	}
	mustChange := targetRole != "user" && targetRole != "scanner"
	targetDoc.Data["passwordHash"] = passHash
	targetDoc.Data["mustChangePassword"] = mustChange
	_ = h.Store.FS.SetDoc(ctx, "users", targetDoc.ID, targetDoc.Data)

	targetEmail := services.Str(targetDoc.Data["email"])
	h.deleteSessionsForEmail(ctx, targetEmail)
	_, _ = h.Store.FS.AddDoc(ctx, "activity_logs", map[string]any{
		"actorEmail":  services.Str(admin["email"]),
		"action":      "reset-sandi",
		"targetEmail": targetEmail,
		"detail":      "Peran target: " + targetRole,
		"createdAt":   services.NowISO(),
	})
	c.JSON(http.StatusOK, gin.H{"ok": true, "mustChangePassword": mustChange})
}

func (h *Handler) AdminDeleteUser(c *gin.Context) {
	admin, ok := h.RequireAdminPerm(c, "users.delete")
	if !ok {
		return
	}
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "ID pengguna tidak valid."})
		return
	}
	ctx := c.Request.Context()
	targetDoc, err := h.Store.FindUserByID(ctx, id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Pengguna tidak ditemukan."})
		return
	}
	targetEmail := services.Str(targetDoc.Data["email"])
	if strings.EqualFold(targetEmail, services.Str(admin["email"])) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Akun kamu sendiri tidak bisa dihapus."})
		return
	}
	h.deleteSessionsForEmail(ctx, targetEmail)
	_ = h.Store.FS.DeleteDoc(ctx, "users", targetDoc.ID)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handler) AdminListOrders(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "orders.read"); !ok {
		return
	}
	ctx := c.Request.Context()
	h.Store.ExpireStaleOrders(ctx)
	docs, err := h.Store.FS.ListDocs(ctx, "orders")
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memuat pesanan."})
		return
	}
	orders := make([]map[string]any, 0, len(docs))
	for _, d := range docs {
		orders = append(orders, h.Store.DecorateOrder(ctx, d.Data))
	}
	services.SortOrdersDesc(orders)
	c.JSON(http.StatusOK, gin.H{"orders": orders})
}

func (h *Handler) AdminUpdateOrder(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "orders.update"); !ok {
		return
	}
	ctx := c.Request.Context()
	code := strings.ToUpper(c.Param("code"))
	doc, err := h.Store.FS.GetDoc(ctx, "orders", code)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Pesanan tidak ditemukan."})
		return
	}
	var body struct {
		Status string `json:"status"`
		Date   string `json:"date"`
		Buyer  *struct {
			Name     string `json:"name"`
			Whatsapp string `json:"whatsapp"`
			Email    string `json:"email"`
		} `json:"buyer"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
		return
	}
	if body.Status == "unpaid" || body.Status == "paid" || body.Status == "cancelled" {
		doc.Data["status"] = body.Status
		if body.Status == "paid" && doc.Data["paidAt"] == nil {
			doc.Data["paidAt"] = services.NowISO()
		}
	}
	if body.Date != "" {
		doc.Data["date"] = body.Date
	}
	if body.Buyer != nil {
		buyer, _ := doc.Data["buyer"].(map[string]any)
		if buyer == nil {
			buyer = map[string]any{}
		}
		name := strings.TrimSpace(body.Buyer.Name)
		wa := strings.TrimSpace(body.Buyer.Whatsapp)
		email := strings.ToLower(strings.TrimSpace(body.Buyer.Email))
		if len(name) < 2 || len(wa) < 9 || !emailRegexp.MatchString(email) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Data pemesan belum benar: nama, WhatsApp, dan email wajib terisi dengan format yang benar."})
			return
		}
		buyer["name"] = name
		buyer["whatsapp"] = wa
		buyer["email"] = email
		doc.Data["buyer"] = buyer
	}
	_ = h.Store.FS.SetDoc(ctx, "orders", code, doc.Data)
	c.JSON(http.StatusOK, gin.H{"order": h.Store.DecorateOrder(ctx, doc.Data)})
}

func (h *Handler) AdminDeleteOrder(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "orders.delete"); !ok {
		return
	}
	ctx := c.Request.Context()
	code := strings.ToUpper(c.Param("code"))
	if err := h.Store.FS.DeleteDoc(ctx, "orders", code); err != nil {
		c.JSON(errToStatus(err), gin.H{"error": "Pesanan tidak ditemukan."})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handler) AdminListRoles(c *gin.Context) {
	ctx := c.Request.Context()
	admin := h.AuthUser(c)
	if admin == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Belum masuk."})
		return
	}
	if !h.Store.HasPerm(ctx, admin, "roles.manage") && !h.Store.HasPerm(ctx, admin, "users.read") {
		c.JSON(http.StatusForbidden, gin.H{"error": "Peran kamu tidak berizin melihat peran."})
		return
	}
	_ = h.Store.LoadRoles(ctx)
	rolesMap := h.Store.GetRolesSnapshot(ctx)
	userDocs, _ := h.Store.FS.ListDocs(ctx, "users")
	membersOf := map[string][]gin.H{}
	for _, u := range userDocs {
		r := services.Str(u.Data["role"])
		membersOf[r] = append(membersOf[r], gin.H{
			"id":        services.Int(u.Data["id"]),
			"name":      services.Str(u.Data["name"]),
			"email":     services.Str(u.Data["email"]),
			"whatsapp":  services.Str(u.Data["whatsapp"]),
			"createdAt": services.Str(u.Data["createdAt"]),
		})
	}
	roles := make([]gin.H, 0, len(rolesMap))
	for name, r := range rolesMap {
		members := membersOf[name]
		if members == nil {
			members = []gin.H{}
		}
		roles = append(roles, gin.H{
			"name":        name,
			"label":       services.Str(r["label"]),
			"permissions": services.StringSlice(r["permissions"]),
			"isSystem":    services.Bool(r["isSystem"]),
			"userCount":   len(members),
			"members":     members,
		})
	}
	sort.Slice(roles, func(i, j int) bool {
		return services.Str(roles[i]["name"]) < services.Str(roles[j]["name"])
	})
	c.JSON(http.StatusOK, gin.H{"roles": roles, "catalog": catalog.PermissionCatalog})
}

var roleNameRegexp = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,30}$`)

func filterValidPerms(in []string) []string {
	valid := map[string]bool{}
	for _, k := range catalog.AllPermissionKeys() {
		valid[k] = true
	}
	out := make([]string, 0, len(in))
	for _, p := range in {
		if valid[p] {
			out = append(out, p)
		}
	}
	return out
}

func (h *Handler) AdminCreateRole(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "roles.manage"); !ok {
		return
	}
	var body struct {
		Name        string   `json:"name"`
		Label       string   `json:"label"`
		Permissions []string `json:"permissions"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
		return
	}
	name := strings.ToLower(strings.TrimSpace(body.Name))
	label := strings.TrimSpace(body.Label)
	perms := filterValidPerms(body.Permissions)
	if !roleNameRegexp.MatchString(name) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Nama peran hanya boleh huruf kecil, angka, dan tanda hubung (2-31 karakter)."})
		return
	}
	if len(label) < 2 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Label peran belum diisi."})
		return
	}
	ctx := c.Request.Context()
	if _, exists := h.Store.GetRolesSnapshot(ctx)[name]; exists {
		c.JSON(http.StatusConflict, gin.H{"error": "Nama peran ini sudah dipakai."})
		return
	}
	_ = h.Store.FS.SetDoc(ctx, "roles", name, map[string]any{
		"name":        name,
		"label":       label,
		"permissions": perms,
		"isSystem":    false,
		"createdAt":   services.NowISO(),
	})
	_ = h.Store.LoadRoles(ctx)
	c.JSON(http.StatusCreated, gin.H{"role": gin.H{"name": name, "label": label, "permissions": perms, "isSystem": false, "userCount": 0}})
}

func (h *Handler) AdminUpdateRole(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "roles.manage"); !ok {
		return
	}
	name := c.Param("name")
	if name == "superadmin" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Peran Super Admin terkunci dan tidak bisa diubah."})
		return
	}
	ctx := c.Request.Context()
	target, exists := h.Store.GetRolesSnapshot(ctx)[name]
	if !exists {
		c.JSON(http.StatusNotFound, gin.H{"error": "Peran tidak ditemukan."})
		return
	}
	var body struct {
		Label       *string  `json:"label"`
		Permissions []string `json:"permissions"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
		return
	}
	label := services.Str(target["label"])
	if body.Label != nil {
		label = strings.TrimSpace(*body.Label)
	}
	if len(label) < 2 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Label peran belum diisi."})
		return
	}
	perms := services.StringSlice(target["permissions"])
	if body.Permissions != nil {
		perms = filterValidPerms(body.Permissions)
	}
	target["label"] = label
	target["permissions"] = perms
	_ = h.Store.FS.SetDoc(ctx, "roles", name, target)
	_ = h.Store.LoadRoles(ctx)
	c.JSON(http.StatusOK, gin.H{"role": gin.H{"name": name, "label": label, "permissions": perms, "isSystem": services.Bool(target["isSystem"])}})
}

func (h *Handler) AdminDeleteRole(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "roles.manage"); !ok {
		return
	}
	name := c.Param("name")
	ctx := c.Request.Context()
	_, exists := h.Store.GetRolesSnapshot(ctx)[name]
	if !exists {
		c.JSON(http.StatusNotFound, gin.H{"error": "Peran tidak ditemukan."})
		return
	}
	if name == "superadmin" || name == "user" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Peran superadmin/user tidak bisa dihapus."})
		return
	}
	users, _ := h.Store.FS.ListDocs(ctx, "users")
	used := 0
	for _, u := range users {
		if services.Str(u.Data["role"]) == name {
			used++
		}
	}
	if used > 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf("Peran ini masih dipakai %d akun. Pindahkan dulu akun-akun itu ke peran lain.", used)})
		return
	}
	_ = h.Store.FS.DeleteDoc(ctx, "roles", name)
	_ = h.Store.LoadRoles(ctx)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handler) AdminListAttractions(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "dashboard"); !ok {
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": h.Store.GetEffectiveTickets(c.Request.Context())})
}

func (h *Handler) AdminCreateAttraction(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "orders.update"); !ok {
		return
	}
	var body struct {
		Name          string `json:"name"`
		Description   string `json:"description"`
		Price         int    `json:"price"`
		Category      string `json:"category"`
		Unit          string   `json:"unit"`
		Image         string   `json:"image"`
		Images        []string `json:"images"`
		IncludedItems []string `json:"includedItems"`
		LoyaltyPoints int      `json:"loyaltyPoints"`
		RequiresSlot  bool   `json:"requiresSlot"`
		DefaultStock  int    `json:"defaultStock"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
		return
	}
	name := strings.TrimSpace(body.Name)
	if len(name) < 2 || body.Price <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Nama dan harga (> 0) wajib diisi."})
		return
	}
	cat := strings.TrimSpace(body.Category)
	if cat == "" {
		cat = "wahana"
	}
	if body.RequiresSlot && body.DefaultStock <= 0 {
		body.DefaultStock = 25
	}
	id := "item-" + services.RandomHex(4)
	ctx := c.Request.Context()
	data := map[string]any{
		"key": "catalog_overrides",
	}
	if doc, err := h.Store.FS.GetDoc(ctx, "settings", "catalog_overrides"); err == nil && doc != nil {
		data = doc.Data
	}
	custom, _ := data["custom"].(map[string]any)
	if custom == nil {
		custom = map[string]any{}
	}
	img := strings.TrimSpace(body.Image)
	if img == "" && len(body.Images) > 0 {
		img = body.Images[0]
	}
	custom[id] = map[string]any{
		"name":          name,
		"description":   strings.TrimSpace(body.Description),
		"includedItems": body.IncludedItems,
		"price":         body.Price,
		"category":      cat,
		"unit":          strings.TrimSpace(body.Unit),
		"image":         img,
		"images":        body.Images,
		"loyaltyPoints": body.LoyaltyPoints,
		"requiresSlot":  body.RequiresSlot,
		"defaultStock":  body.DefaultStock,
		"color":         "tosca",
	}
	data["custom"] = custom
	data["updatedAt"] = services.NowISO()
	if err := h.Store.FS.SetDoc(ctx, "settings", "catalog_overrides", data); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal menambah wahana/rental."})
		return
	}
	created, _ := h.Store.TicketByID(ctx, id)
	c.JSON(http.StatusCreated, gin.H{"item": created})
}

func (h *Handler) AdminUpdateAttraction(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "orders.update"); !ok {
		return
	}
	id := c.Param("id")
	ctx := c.Request.Context()
	if _, ok := h.Store.TicketByID(ctx, id); !ok {
		c.JSON(http.StatusNotFound, gin.H{"error": "Wahana / tiket tidak ditemukan."})
		return
	}
	var body struct {
		Name          *string `json:"name"`
		Description   *string `json:"description"`
		Price         *int     `json:"price"`
		Image         *string  `json:"image"`
		Images        []string `json:"images"`
		IncludedItems []string `json:"includedItems"`
		Category      *string  `json:"category"`
		Unit          *string `json:"unit"`
		LoyaltyPoints *int    `json:"loyaltyPoints"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "JSON tidak valid"})
		return
	}
	data := map[string]any{"key": "catalog_overrides"}
	if doc, err := h.Store.FS.GetDoc(ctx, "settings", "catalog_overrides"); err == nil && doc != nil {
		data = doc.Data
	}
	custom, _ := data["custom"].(map[string]any)
	items, _ := data["items"].(map[string]any)
	if items == nil {
		items = map[string]any{}
	}
	targetMap := items
	isCustom := false
	if custom != nil && custom[id] != nil {
		targetMap = custom
		isCustom = true
	}
	ov, _ := targetMap[id].(map[string]any)
	if ov == nil {
		ov = map[string]any{}
	}
	if body.Name != nil && strings.TrimSpace(*body.Name) != "" {
		ov["name"] = strings.TrimSpace(*body.Name)
	}
	if body.Description != nil {
		ov["description"] = strings.TrimSpace(*body.Description)
	}
	if body.Price != nil && *body.Price > 0 {
		ov["price"] = *body.Price
	}
	if body.Image != nil {
		ov["image"] = strings.TrimSpace(*body.Image)
	}
	if body.Images != nil {
		ov["images"] = body.Images
		if len(body.Images) > 0 && (body.Image == nil || strings.TrimSpace(*body.Image) == "") {
			ov["image"] = body.Images[0]
		}
	}
	if body.IncludedItems != nil {
		ov["includedItems"] = body.IncludedItems
	}
	if body.Category != nil && strings.TrimSpace(*body.Category) != "" {
		ov["category"] = strings.TrimSpace(*body.Category)
	}
	if body.Unit != nil && strings.TrimSpace(*body.Unit) != "" {
		ov["unit"] = strings.TrimSpace(*body.Unit)
	}
	if body.LoyaltyPoints != nil && *body.LoyaltyPoints >= 0 {
		ov["loyaltyPoints"] = *body.LoyaltyPoints
	}
	targetMap[id] = ov
	if isCustom {
		data["custom"] = custom
	} else {
		data["items"] = items
	}
	data["updatedAt"] = services.NowISO()
	if err := h.Store.FS.SetDoc(ctx, "settings", "catalog_overrides", data); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal menyimpan perubahan wahana."})
		return
	}
	updated, _ := h.Store.TicketByID(ctx, id)
	c.JSON(http.StatusOK, gin.H{"item": updated})
}

func (h *Handler) AdminDeleteAttraction(c *gin.Context) {
	if _, ok := h.RequireAdminPerm(c, "orders.update"); !ok {
		return
	}
	id := c.Param("id")
	ctx := c.Request.Context()
	data := map[string]any{"key": "catalog_overrides"}
	if doc, err := h.Store.FS.GetDoc(ctx, "settings", "catalog_overrides"); err == nil && doc != nil {
		data = doc.Data
	}
	if custom, ok := data["custom"].(map[string]any); ok && custom[id] != nil {
		delete(custom, id)
		data["custom"] = custom
	} else {
		deleted := services.StringSlice(data["deleted"])
		deleted = append(deleted, id)
		data["deleted"] = deleted
	}
	data["updatedAt"] = services.NowISO()
	_ = h.Store.FS.SetDoc(ctx, "settings", "catalog_overrides", data)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}
