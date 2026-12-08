package services

import (
	"context"
	"errors"
	"fmt"
	"log"
	"math/rand"
	"sort"
	"strings"
	"sync"
	"time"

	"ticketing-backend/internal/catalog"
	"ticketing-backend/internal/config"
	"ticketing-backend/internal/firestore"
)

const PaymentWindow = 10 * time.Minute

var jakartaLoc = func() *time.Location {
	loc, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		return time.FixedZone("WIB", 7*3600)
	}
	return loc
}()

type Store struct {
	FS           *firestore.Client
	Cfg          config.Config
	TicketSecret string

	roleMu    sync.RWMutex
	roleCache map[string]map[string]any
}

func NewStore(fs *firestore.Client, cfg config.Config) *Store {
	return &Store{
		FS:           fs,
		Cfg:          cfg,
		TicketSecret: cfg.TicketSecret,
	}
}

func TodayJakarta() string {
	return time.Now().In(jakartaLoc).Format("2006-01-02")
}

func NowISO() string {
	return time.Now().UTC().Format(time.RFC3339Nano)
}

func Str(v any) string {
	if v == nil {
		return ""
	}
	if s, ok := v.(string); ok {
		return s
	}
	return fmt.Sprintf("%v", v)
}

func Int(v any) int {
	switch n := v.(type) {
	case int:
		return n
	case int64:
		return int(n)
	case float64:
		return int(n)
	default:
		return 0
	}
}

func Bool(v any) bool {
	b, _ := v.(bool)
	return b
}

func StringSlice(v any) []string {
	arr, ok := v.([]any)
	if !ok {
		if ss, ok := v.([]string); ok {
			return ss
		}
		return []string{}
	}
	out := make([]string, 0, len(arr))
	for _, item := range arr {
		if s, ok := item.(string); ok {
			out = append(out, s)
		}
	}
	return out
}

func (s *Store) InitAndSeed(ctx context.Context) error {
	if err := s.FS.Ping(ctx); err != nil {
		return err
	}

	// 1. Ticket secret
	if s.TicketSecret == "" {
		doc, err := s.FS.GetDoc(ctx, "settings", "ticket_secret")
		if err == nil && Str(doc.Data["value"]) != "" {
			s.TicketSecret = Str(doc.Data["value"])
		} else {
			s.TicketSecret = RandomHex(32)
			_ = s.FS.SetDoc(ctx, "settings", "ticket_secret", map[string]any{
				"key":   "ticket_secret",
				"value": s.TicketSecret,
			})
		}
	}

	// 2. Roles
	existingRoles, err := s.FS.ListDocs(ctx, "roles")
	if err == nil {
		roleMap := make(map[string]firestore.Doc, len(existingRoles))
		for _, r := range existingRoles {
			roleMap[r.ID] = r
		}
		seedRoles := []map[string]any{
			{"name": "superadmin", "label": "Super Admin", "permissions": catalog.AllPermissionKeys(), "isSystem": true},
			{"name": "admin", "label": "Admin", "permissions": []string{"dashboard", "users.read", "users.create", "users.update", "orders.read", "orders.update", "logs"}, "isSystem": true},
			{"name": "scanner", "label": "Scanner", "permissions": []string{"scan"}, "isSystem": true},
			{"name": "user", "label": "Pengguna", "permissions": []string{}, "isSystem": true},
			{"name": "manajer", "label": "Manajer", "permissions": []string{"dashboard", "users.read", "orders.read", "logs", "revenue"}, "isSystem": false},
			{"name": "cs-loket", "label": "Customer Service", "permissions": []string{"dashboard", "users.read", "users.update", "orders.read", "orders.update", "logs"}, "isSystem": false},
			{"name": "scanner-cadangan", "label": "Scanner Cadangan", "permissions": []string{"scan"}, "isSystem": false},
		}
		for _, sr := range seedRoles {
			name := Str(sr["name"])
			existing, exists := roleMap[name]
			if !exists {
				sr["createdAt"] = NowISO()
				_ = s.FS.SetDoc(ctx, "roles", name, sr)
				continue
			}
			// Superadmin always holds full catalog; backfill empty system roles created manually.
			curPerms := StringSlice(existing.Data["permissions"])
			if name == "superadmin" && len(curPerms) != len(catalog.AllPermissionKeys()) {
				existing.Data["permissions"] = catalog.AllPermissionKeys()
				_ = s.FS.SetDoc(ctx, "roles", name, existing.Data)
			} else if Bool(sr["isSystem"]) && name != "user" && len(curPerms) == 0 {
				existing.Data["permissions"] = sr["permissions"]
				_ = s.FS.SetDoc(ctx, "roles", name, existing.Data)
			}
		}
	}
	_ = s.LoadRoles(ctx)

	// 3. Default users (superadmin, admin, scanners)
	existingUsers, err := s.FS.ListDocs(ctx, "users")
	if err == nil {
		byEmail := make(map[string]*firestore.Doc, len(existingUsers))
		maxID := 0
		for i := range existingUsers {
			u := &existingUsers[i]
			byEmail[strings.ToLower(Str(u.Data["email"]))] = u
			if id := Int(u.Data["id"]); id > maxID {
				maxID = id
			}
		}
		// Backfill numeric id if any manually-created Firestore user lacks one
		for _, u := range existingUsers {
			if Int(u.Data["id"]) == 0 {
				maxID++
				u.Data["id"] = maxID
				_ = s.FS.SetDoc(ctx, "users", u.ID, u.Data)
			}
		}
		adminHash := SHA256Hex("admin123")
		scannerHash := SHA256Hex("scan123")
		defaultUsers := []map[string]any{
			{"name": "Super Admin", "email": "superadmin.nurdin@tmii.id", "whatsapp": "081200000000", "passwordHash": adminHash, "role": "superadmin"},
			{"name": "Gerbang 1", "email": "gerbang1@tmii.id", "whatsapp": "081200000001", "passwordHash": scannerHash, "role": "scanner"},
			{"name": "Pintu Istana Boneka", "email": "istana@tmii.id", "whatsapp": "081200000002", "passwordHash": scannerHash, "role": "scanner"},
			{"name": "Admin", "email": "admin.nurdin@tmii.id", "whatsapp": "081200000003", "passwordHash": adminHash, "role": "admin"},
		}
		for _, du := range defaultUsers {
			email := Str(du["email"])
			if existing, ok := byEmail[email]; ok {
				if Str(existing.Data["passwordHash"]) == "" {
					existing.Data["passwordHash"] = du["passwordHash"]
					_ = s.FS.SetDoc(ctx, "users", existing.ID, existing.Data)
					log.Printf("Password hash bawaan dilengkapi di Firestore: %s", email)
				}
				continue
			}
			maxID++
			du["id"] = maxID
			du["mustChangePassword"] = false
			du["createdAt"] = NowISO()
			_ = s.FS.SetDoc(ctx, "users", email, du)
			log.Printf("Akun bawaan dibuat di Firestore: %s", email)
		}
	}

	// 4. Example orders (only if orders collection is empty)
	existingOrders, err := s.FS.ListDocs(ctx, "orders")
	if err == nil && len(existingOrders) == 0 {
		now := NowISO()
		examples := []map[string]any{
			{
				"code": "TMII-2026-0001", "ownerEmail": "", "status": "unpaid", "date": catalog.DefaultVisitDate,
				"adults": 2, "children": 1,
				"items":         []map[string]any{{"id": "tiket-masuk", "qty": 3}, {"id": "anjungan", "qty": 3}},
				"buyer":         map[string]any{"name": "Pengguna contoh", "whatsapp": "081200000000", "email": "nama@email.com"},
				"paymentMethod": "qris", "serviceFee": catalog.ServiceFee,
				"emailStatus": "Belum dikirim, menunggu pembayaran", "isExample": true, "createdAt": now, "paidAt": nil,
			},
			{
				"code": "TMII-2026-0000", "ownerEmail": "", "status": "paid", "date": catalog.DefaultVisitDate,
				"adults": 2, "children": 1,
				"items":         []map[string]any{{"id": "tiket-masuk", "qty": 3}, {"id": "kereta-gantung", "qty": 3}},
				"buyer":         map[string]any{"name": "Pengguna contoh", "whatsapp": "081200000000", "email": "nama@email.com"},
				"paymentMethod": "qris", "serviceFee": catalog.ServiceFee,
				"emailStatus": "Terkirim ke email pemesan (contoh)", "isExample": true, "createdAt": now, "paidAt": now,
			},
			{
				"code": "TMII-2026-0002", "ownerEmail": "", "status": "paid", "date": "2026-12-27",
				"adults": 2, "children": 2,
				"items":         []map[string]any{{"id": "paket-keluarga", "qty": 1}},
				"buyer":         map[string]any{"name": "Pengguna contoh", "whatsapp": "081200000000", "email": "nama@email.com"},
				"paymentMethod": "ewallet", "serviceFee": catalog.ServiceFee,
				"emailStatus": "Terkirim ke email pemesan (contoh)", "isExample": true, "createdAt": now, "paidAt": now,
			},
		}
		for _, ord := range examples {
			code := Str(ord["code"])
			_ = s.FS.SetDoc(ctx, "orders", code, ord)
			if Str(ord["status"]) == "paid" {
				_, _ = s.EnsureTicketForOrder(ctx, ord)
			}
		}
		log.Println("3 pesanan contoh dibuat di Firestore.")
	}

	// 5. Default loyalty rewards (seed missing dummy rewards)
	if existingRewards, err := s.FS.ListDocs(ctx, "loyalty_rewards"); err == nil {
		hasReward := make(map[string]bool, len(existingRewards))
		for _, r := range existingRewards {
			hasReward[r.ID] = true
		}
		defaults := []map[string]any{
			{"id": "rew-drink", "title": "Voucher Minuman Dingin", "description": "Gratis 1 minuman dingin di booth resmi kawasan TMII.", "pointsCost": 5, "image": "assets/restoran.jpg", "active": true, "createdAt": NowISO()},
			{"id": "rew-keychain", "title": "Gantungan Kunci Eksklusif TMII", "description": "Merchandise suvenir gantungan kunci edisi Taman Mini.", "pointsCost": 8, "image": "assets/museum-indonesia.jpg", "active": true, "createdAt": NowISO()},
			{"id": "rew-bike", "title": "Diskon 50% Sewa Sepeda", "description": "Potongan 50% untuk 1 jam sewa Sepeda Kayuh atau Sepeda Listrik.", "pointsCost": 10, "image": "assets/kereta-keliling.jpg", "active": true, "createdAt": NowISO()},
			{"id": "rew-tumbler", "title": "Tumbler / Topi Edisi TMII", "description": "Tukarkan di pusat informasi untuk 1 suvenir tumbler atau topi TMII.", "pointsCost": 18, "image": "assets/istana-anak.jpg", "active": true, "createdAt": NowISO()},
			{"id": "rew-gate", "title": "1x Tiket Masuk Gerbang Gratis", "description": "Gratis 1 tiket masuk gerbang TMII untuk kunjungan berikutnya.", "pointsCost": 25, "image": "assets/gerbang.jpg", "active": true, "createdAt": NowISO()},
		}
		for _, rw := range defaults {
			if !hasReward[Str(rw["id"])] {
				_ = s.FS.SetDoc(ctx, "loyalty_rewards", Str(rw["id"]), rw)
			} else {
				for _, er := range existingRewards {
					if er.ID == Str(rw["id"]) && Str(er.Data["image"]) == "" {
						er.Data["image"] = rw["image"]
						_ = s.FS.SetDoc(ctx, "loyalty_rewards", er.ID, er.Data)
					}
				}
			}
		}
	}

	return nil
}

func (s *Store) LoadRoles(ctx context.Context) error {
	docs, err := s.FS.ListDocs(ctx, "roles")
	if err != nil {
		return err
	}
	m := make(map[string]map[string]any, len(docs))
	for _, d := range docs {
		m[d.ID] = d.Data
	}
	s.roleMu.Lock()
	s.roleCache = m
	s.roleMu.Unlock()
	return nil
}

func (s *Store) GetRolesSnapshot(ctx context.Context) map[string]map[string]any {
	s.roleMu.RLock()
	has := len(s.roleCache) > 0
	s.roleMu.RUnlock()
	if !has {
		_ = s.LoadRoles(ctx)
	}
	s.roleMu.RLock()
	defer s.roleMu.RUnlock()
	out := make(map[string]map[string]any, len(s.roleCache))
	for k, v := range s.roleCache {
		out[k] = v
	}
	return out
}

func (s *Store) PermissionsFor(ctx context.Context, roleName string) []string {
	roles := s.GetRolesSnapshot(ctx)
	r, ok := roles[roleName]
	if !ok {
		return []string{}
	}
	return StringSlice(r["permissions"])
}

func (s *Store) HasPerm(ctx context.Context, user map[string]any, perm string) bool {
	if user == nil {
		return false
	}
	role := Str(user["role"])
	if role == "" {
		role = "user"
	}
	for _, p := range s.PermissionsFor(ctx, role) {
		if p == perm {
			return true
		}
	}
	return false
}

func (s *Store) HasAnyAdminPerm(ctx context.Context, user map[string]any) bool {
	if user == nil {
		return false
	}
	role := Str(user["role"])
	if role == "" {
		role = "user"
	}
	return len(s.PermissionsFor(ctx, role)) > 0
}

func (s *Store) ComputeLoyaltyPoints(ctx context.Context, email string) int {
	if s.FS == nil || email == "" {
		return 0
	}
	docs, err := s.FS.ListDocs(ctx, "orders")
	if err != nil {
		return 0
	}
	clean := strings.ToLower(strings.TrimSpace(email))
	points := 0
	for _, d := range docs {
		if Str(d.Data["status"]) != "paid" {
			continue
		}
		owner := strings.ToLower(Str(d.Data["ownerEmail"]))
		buyer, _ := d.Data["buyer"].(map[string]any)
		buyerEmail := strings.ToLower(Str(buyer["email"]))
		if owner != clean && buyerEmail != clean {
			continue
		}
		total := Int(d.Data["serviceFee"])
		itemPts := 0
		if rawItems, ok := d.Data["items"].([]any); ok {
			for _, ri := range rawItems {
				m, _ := ri.(map[string]any)
				id := Str(m["id"])
				qty := Int(m["qty"])
				if t, ok := s.TicketByID(ctx, id); ok {
					total += t.Price * qty
					if t.LoyaltyPoints > 0 {
						itemPts += t.LoyaltyPoints * qty
					}
				}
			}
		}
		pts := itemPts
		if pts == 0 {
			pts = total / 10000
			if pts < 1 && total > 0 {
				pts = 1
			}
		}
		points += pts
	}
	if reds, err := s.FS.ListDocs(ctx, "loyalty_redemptions"); err == nil {
		for _, r := range reds {
			if strings.EqualFold(Str(r.Data["email"]), clean) {
				points -= Int(r.Data["pointsCost"])
			}
		}
	}
	if points < 0 {
		return 0
	}
	return points
}

func (s *Store) PublicUser(ctx context.Context, user map[string]any) map[string]any {
	role := Str(user["role"])
	if role == "" {
		role = "user"
	}
	email := Str(user["email"])
	return map[string]any{
		"id":                 Int(user["id"]),
		"name":               Str(user["name"]),
		"email":              email,
		"whatsapp":           Str(user["whatsapp"]),
		"role":               role,
		"permissions":        s.PermissionsFor(ctx, role),
		"mustChangePassword": Bool(user["mustChangePassword"]),
		"points":             s.ComputeLoyaltyPoints(ctx, email),
		"allowedZone":        Str(user["allowedZone"]),
	}
}

func (s *Store) FindUserByEmail(ctx context.Context, email string) (*firestore.Doc, error) {
	clean := strings.ToLower(strings.TrimSpace(email))
	if clean == "" {
		return nil, firestore.ErrNotFound
	}
	// Primary key is email, but fall back to list scan if doc ID was created by UID.
	if doc, err := s.FS.GetDoc(ctx, "users", clean); err == nil {
		return doc, nil
	}
	docs, err := s.FS.ListDocs(ctx, "users")
	if err != nil {
		return nil, err
	}
	for i := range docs {
		if strings.EqualFold(Str(docs[i].Data["email"]), clean) {
			return &docs[i], nil
		}
	}
	return nil, firestore.ErrNotFound
}

func (s *Store) FindUserByID(ctx context.Context, id int) (*firestore.Doc, error) {
	docs, err := s.FS.ListDocs(ctx, "users")
	if err != nil {
		return nil, err
	}
	for i := range docs {
		if Int(docs[i].Data["id"]) == id {
			return &docs[i], nil
		}
	}
	return nil, firestore.ErrNotFound
}

func (s *Store) NextUserID(ctx context.Context) int {
	docs, err := s.FS.ListDocs(ctx, "users")
	if err != nil {
		return 1
	}
	maxID := 0
	for _, d := range docs {
		if id := Int(d.Data["id"]); id > maxID {
			maxID = id
		}
	}
	return maxID + 1
}

func (s *Store) ExpireStaleOrders(ctx context.Context) {
	if s.FS == nil {
		return
	}
	docs, err := s.FS.ListDocs(ctx, "orders")
	if err != nil {
		return
	}
	cutoff := time.Now().Add(-PaymentWindow)
	for _, d := range docs {
		if Str(d.Data["status"]) != "unpaid" {
			continue
		}
		created, err := time.Parse(time.RFC3339Nano, Str(d.Data["createdAt"]))
		if err != nil {
			created, err = time.Parse(time.RFC3339, Str(d.Data["createdAt"]))
		}
		if err == nil && created.Before(cutoff) {
			d.Data["status"] = "cancelled"
			_ = s.FS.SetDoc(ctx, "orders", d.ID, d.Data)
		}
	}
}

func (s *Store) FindTicketByOrderCode(ctx context.Context, orderCode string) (*firestore.Doc, error) {
	docs, err := s.FS.ListDocs(ctx, "tickets")
	if err != nil {
		return nil, err
	}
	for i := range docs {
		if strings.EqualFold(Str(docs[i].Data["orderCode"]), orderCode) {
			return &docs[i], nil
		}
	}
	return nil, firestore.ErrNotFound
}

func (s *Store) EnsureTicketForOrder(ctx context.Context, order map[string]any) (map[string]any, error) {
	if order == nil || Str(order["status"]) != "paid" {
		return nil, nil
	}
	code := Str(order["code"])
	doc, err := s.FindTicketByOrderCode(ctx, code)
	if err == nil && doc != nil {
		if Str(doc.Data["scanCode"]) == "" {
			doc.Data["scanCode"] = NewScanCode()
			_ = s.FS.SetDoc(ctx, "tickets", doc.ID, doc.Data)
		}
		return doc.Data, nil
	}
	if err != nil && !errors.Is(err, firestore.ErrNotFound) {
		return nil, err
	}

	tid := NewUUIDv4()
	ticket := map[string]any{
		"id":         tid,
		"orderCode":  code,
		"status":     "active",
		"scanCode":   NewScanCode(),
		"issuedAt":   NowISO(),
		"redeemedAt": nil,
		"redeemedBy": "",
	}
	if err := s.FS.SetDoc(ctx, "tickets", tid, ticket); err != nil {
		return nil, err
	}
	return ticket, nil
}

func (s *Store) TicketPayload(order, ticket map[string]any, step *int64) map[string]any {
	p := map[string]any{
		"tid":  Str(ticket["id"]),
		"code": Str(order["code"]),
		"date": Str(order["date"]),
		"a":    Int(order["adults"]),
		"c":    Int(order["children"]),
	}
	if step != nil {
		p["step"] = *step
	}
	return p
}

func (s *Store) DecorateOrder(ctx context.Context, raw map[string]any) map[string]any {
	if raw == nil {
		return nil
	}
	out := make(map[string]any, len(raw)+3)
	for k, v := range raw {
		out[k] = v
	}
	if Str(out["status"]) == "unpaid" {
		if t, err := time.Parse(time.RFC3339Nano, Str(out["createdAt"])); err == nil {
			out["expiresAt"] = t.Add(PaymentWindow).UTC().Format(time.RFC3339Nano)
		}
	}
	if Str(out["status"]) == "paid" {
		if ticket, err := s.EnsureTicketForOrder(ctx, out); err == nil && ticket != nil {
			out["ticket"] = map[string]any{
				"id":       Str(ticket["id"]),
				"status":   Str(ticket["status"]),
				"scanCode": Str(ticket["scanCode"]),
			}
			if qr, err := SignPayload(s.TicketSecret, s.TicketPayload(out, ticket, nil)); err == nil {
				out["qrPayload"] = qr
			}
		}
	}
	return out
}

func (s *Store) MarkOrderPaid(ctx context.Context, code, methodLabel string) (map[string]any, error) {
	doc, err := s.FS.GetDoc(ctx, "orders", code)
	if err != nil {
		return nil, err
	}
	if Str(doc.Data["status"]) != "unpaid" {
		return doc.Data, nil
	}
	buyer, _ := doc.Data["buyer"].(map[string]any)
	email := Str(buyer["email"])
	emailStatus := fmt.Sprintf("Terkirim ke %s (simulasi versi contoh)", email)
	if MailConfigured(s.Cfg) {
		emailStatus = fmt.Sprintf("Mengirim e-tiket ke %s...", email)
	}
	doc.Data["status"] = "paid"
	doc.Data["paidAt"] = NowISO()
	doc.Data["emailStatus"] = emailStatus
	if methodLabel != "" {
		doc.Data["paymentMethod"] = methodLabel
	}
	if err := s.FS.SetDoc(ctx, "orders", code, doc.Data); err != nil {
		return nil, err
	}
	decorated := s.DecorateOrder(ctx, doc.Data)
	if MailConfigured(s.Cfg) {
		go func(orderSnapshot map[string]any) {
			bgCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			status := fmt.Sprintf("Terkirim ke %s", email)
			if err := SendTicketEmail(s.Cfg, orderSnapshot); err != nil {
				status = fmt.Sprintf("Gagal kirim ke %s: %s", email, err.Error())
			}
			if latest, err := s.FS.GetDoc(bgCtx, "orders", code); err == nil {
				latest.Data["emailStatus"] = status
				_ = s.FS.SetDoc(bgCtx, "orders", code, latest.Data)
			}
		}(decorated)
	}
	return decorated, nil
}

func (s *Store) MakeOrderCode(ctx context.Context) string {
	existing := map[string]bool{}
	if docs, err := s.FS.ListDocs(ctx, "orders"); err == nil {
		for _, d := range docs {
			existing[d.ID] = true
		}
	}
	rng := rand.New(rand.NewSource(time.Now().UnixNano()))
	for {
		code := fmt.Sprintf("TMII-2026-%d", 1000+rng.Intn(9000))
		if !existing[code] {
			return code
		}
	}
}

func SortOrdersDesc(orders []map[string]any) {
	sort.Slice(orders, func(i, j int) bool {
		return Str(orders[i]["createdAt"]) > Str(orders[j]["createdAt"])
	})
}

func (s *Store) GetEffectiveTickets(ctx context.Context) []catalog.Ticket {
	var ovItems map[string]any
	var customItems map[string]any
	deletedMap := map[string]bool{}

	if s.FS != nil {
		if doc, err := s.FS.GetDoc(ctx, "settings", "catalog_overrides"); err == nil && doc != nil {
			ovItems, _ = doc.Data["items"].(map[string]any)
			customItems, _ = doc.Data["custom"].(map[string]any)
			for _, id := range StringSlice(doc.Data["deleted"]) {
				deletedMap[id] = true
			}
		}
	}

	out := make([]catalog.Ticket, 0, len(catalog.Tickets)+len(customItems))
	for _, base := range catalog.Tickets {
		if deletedMap[base.ID] {
			continue
		}
		t := base
		if t.LoyaltyPoints == 0 {
			p := t.Price / 10000
			if p < 1 {
				p = 1
			}
			t.LoyaltyPoints = p
		}
		if ov, ok := ovItems[t.ID].(map[string]any); ok {
			applyTicketOverride(&t, ov)
		}
		out = append(out, t)
	}

	for id, raw := range customItems {
		if deletedMap[id] {
			continue
		}
		m, _ := raw.(map[string]any)
		if m == nil {
			continue
		}
		t := catalog.Ticket{
			ID:           id,
			Color:        Str(m["color"]),
			Category:     Str(m["category"]),
			Layout:       "row",
			Unit:         Str(m["unit"]),
			Image:        Str(m["image"]),
			ImageAlt:     Str(m["name"]),
			Width:        1200,
			Height:       800,
			PerPerson:    !Bool(m["requiresSlot"]) && Str(m["category"]) != "paket",
			RequiresSlot: Bool(m["requiresSlot"]),
			DefaultStock: Int(m["defaultStock"]),
		}
		if t.Color == "" {
			t.Color = "tosca"
		}
		if t.Unit == "" {
			if t.RequiresSlot {
				t.Unit = "unit / jam"
			} else {
				t.Unit = "orang"
			}
		}
		if t.Image == "" {
			t.Image = "assets/danau-archipelago.jpg"
		}
		applyTicketOverride(&t, m)
		out = append(out, t)
	}
	return out
}

func applyTicketOverride(t *catalog.Ticket, ov map[string]any) {
	if n := Str(ov["name"]); n != "" {
		t.Name = n
	}
	if desc := Str(ov["description"]); desc != "" {
		t.Description = desc
	}
	if p := Int(ov["price"]); p > 0 {
		t.Price = p
	}
	if img := Str(ov["image"]); img != "" {
		t.Image = img
	}
	if imgs := StringSlice(ov["images"]); len(imgs) > 0 {
		t.Images = imgs
		if t.Image == "" {
			t.Image = imgs[0]
		}
	}
	if cat := Str(ov["category"]); cat != "" {
		t.Category = cat
	}
	if u := Str(ov["unit"]); u != "" {
		t.Unit = u
	}
	if lp, hasLP := ov["loyaltyPoints"]; hasLP {
		if n := Int(lp); n >= 0 {
			t.LoyaltyPoints = n
		}
	}
}

func (s *Store) GetEffectiveWahana(ctx context.Context) []catalog.Wahana {
	out := make([]catalog.Wahana, len(catalog.WahanaList))
	copy(out, catalog.WahanaList)
	existing := map[string]bool{}
	for _, w := range out {
		if w.TicketID != "" {
			existing[w.TicketID] = true
		}
	}
	for _, t := range s.GetEffectiveTickets(ctx) {
		if existing[t.ID] || t.ID == "paket-keluarga" || t.ID == "tiket-masuk" {
			continue
		}
		lbl := "Wahana"
		if t.Category == "sewa" {
			lbl = "Sewa & Permainan"
		} else if t.Category == "budaya" {
			lbl = "Budaya"
		}
		out = append(out, catalog.Wahana{
			Name:     t.Name,
			Label:    lbl,
			Color:    t.Color,
			Text:     t.Description,
			TicketID: t.ID,
			Detail:   t.Description,
			Image:    t.Image,
			Images:   t.Images,
			Width:    1200,
			Height:   800,
		})
	}
	return out
}

func (s *Store) TicketByID(ctx context.Context, id string) (catalog.Ticket, bool) {
	for _, t := range s.GetEffectiveTickets(ctx) {
		if t.ID == id {
			return t, true
		}
	}
	return catalog.Ticket{}, false
}
