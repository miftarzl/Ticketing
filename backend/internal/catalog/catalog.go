package catalog

const (
	ServiceFee       = 5000
	DefaultVisitDate = "2026-12-26"
)

var Coordinates = map[string]float64{
	"lat": -6.30167,
	"lng": 106.89667,
}

type Ticket struct {
	ID               string `json:"id"`
	Color            string `json:"color"`
	Name             string `json:"name"`
	Description      string `json:"description"`
	Price            int    `json:"price"`
	Unit             string `json:"unit"`
	PerPerson        bool   `json:"perPerson,omitempty"`
	RequiresSlot     bool   `json:"requiresSlot,omitempty"`
	DefaultStock     int    `json:"defaultStock,omitempty"`
	LoyaltyPoints    int    `json:"loyaltyPoints,omitempty"`
	CapacityAdults   int    `json:"capacityAdults,omitempty"`
	CapacityChildren int    `json:"capacityChildren,omitempty"`
	Category         string `json:"category"`
	Layout           string `json:"layout"`
	Image            string   `json:"image"`
	Images           []string `json:"images,omitempty"`
	IncludedItems    []string `json:"includedItems,omitempty"`
	ImageAlt         string   `json:"imageAlt"`
	Width            int    `json:"width"`
	Height           int    `json:"height"`
}

var TimeSlots = []string{"08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"}

type Wahana struct {
	Name     string `json:"name"`
	Label    string `json:"label"`
	Color    string `json:"color"`
	Text     string `json:"text"`
	TicketID string `json:"ticketId,omitempty"`
	Detail   string `json:"detail"`
	Image    string   `json:"image"`
	Images   []string `json:"images,omitempty"`
	Width    int      `json:"width"`
	Height   int    `json:"height"`
}

type PaymentMethod struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Text string `json:"text"`
}

type PermissionItem struct {
	Key   string `json:"key"`
	Label string `json:"label"`
}

var Tickets = []Ticket{
	{
		ID: "paket-keluarga", Color: "kunyit", Name: "Paket Paspor Keluarga",
		Description:      "Tiket masuk dan semua wahana untuk sampai 2 dewasa dan 2 anak per paket, cukup satu QR untuk sekeluarga. Rombongan lebih besar dari itu? Tambah jumlah paketnya di halaman pemesanan.",
		Price:            199000, Unit: "paket", CapacityAdults: 2, CapacityChildren: 2,
		Category: "paket", Layout: "flagship", Image: "assets/istana-anak.jpg",
		ImageAlt: "Istana Anak-Anak Indonesia di TMII", Width: 960, Height: 720,
	},
	{
		ID: "tiket-masuk", Color: "daun", Name: "Tiket Masuk Gerbang",
		Description: "Wajib untuk semua pengunjung. Dari gerbang, kamu bebas berjalan ke area anjungan dan taman di seluruh kawasan.",
		Price:       25000, Unit: "orang", PerPerson: true, Category: "wajib", Layout: "large",
		Image: "assets/gerbang.jpg", ImageAlt: "Gerbang utama Taman Mini Indonesia Indah", Width: 1024, Height: 1365,
	},
	{
		ID: "anjungan", Color: "bata", Name: "Anjungan Daerah",
		Description: "Rumah adat dari berbagai provinsi, masing-masing dengan pakaian, alat musik, dan kerajinan daerahnya.",
		Price:       15000, Unit: "orang", PerPerson: true, Category: "budaya", Layout: "side",
		Image: "assets/anjungan-tongkonan.jpg", ImageAlt: "Deretan rumah Tongkonan di Anjungan Sulawesi Selatan TMII", Width: 870, Height: 580,
	},
	{
		ID: "museum-indonesia", Color: "nila", Name: "Museum Indonesia",
		Description: "Koleksi budaya dari berbagai daerah di satu gedung.",
		Price:       20000, Unit: "orang", PerPerson: true, Category: "budaya", Layout: "row",
		Image: "assets/museum-indonesia.jpg", ImageAlt: "Gedung Museum Indonesia di TMII", Width: 1280, Height: 720,
	},
	{
		ID: "kereta-gantung", Color: "tosca", Name: "Kereta Gantung",
		Description: "Melihat danau dan anjungan TMII dari kabin di atas.",
		Price:       50000, Unit: "orang", PerPerson: true, Category: "wahana", Layout: "row",
		Image: "assets/kereta-gantung.jpg", ImageAlt: "Kabin kereta gantung di atas Danau Archipelago TMII", Width: 1200, Height: 800,
	},
	{
		ID: "teater-keong-mas", Color: "anggrek", Name: "Teater IMAX Keong Mas",
		Description: "Film budaya di layar raksasa berbentuk keong emas.",
		Price:       35000, Unit: "orang", PerPerson: true, Category: "wahana", Layout: "row",
		Image: "assets/keong-mas.jpg", ImageAlt: "Teater IMAX Keong Mas di TMII", Width: 1280, Height: 720,
	},
	{
		ID: "sepeda-biasa", Color: "daun", Name: "Sepeda Kayuh",
		Description: "Sewa sepeda kayuh untuk keliling area danau dan anjungan. Pilih jam main saat pemesanan.",
		Price:       25000, Unit: "unit / jam", RequiresSlot: true, DefaultStock: 25, Category: "sewa", Layout: "row",
		Image: "assets/kereta-keliling.jpg", ImageAlt: "Jalur sepeda dan transportasi keliling di TMII", Width: 1280, Height: 720,
	},
	{
		ID: "sepeda-listrik", Color: "tosca", Name: "Sepeda Listrik",
		Description: "Sewa sepeda listrik santai tanpa capek mengayuh. Pilih jam main saat pemesanan.",
		Price:       50000, Unit: "unit / jam", RequiresSlot: true, DefaultStock: 25, Category: "sewa", Layout: "row",
		Image: "assets/kereta-keliling.jpg", ImageAlt: "Sepeda listrik dan angkutan kawasan TMII", Width: 1280, Height: 720,
	},
	{
		ID: "bebek-bebekan", Color: "nila", Name: "Perahu Bebek-Bebekan",
		Description: "Permainan perahu kayuh berbentuk bebek di Danau Archipelago. Pilih jam main saat pemesanan.",
		Price:       40000, Unit: "unit / sesi", RequiresSlot: true, DefaultStock: 25, Category: "sewa", Layout: "row",
		Image: "assets/danau-archipelago.jpg", ImageAlt: "Danau Archipelago TMII untuk perahu bebek-bebekan", Width: 1280, Height: 960,
	},
}

var WahanaList = []Wahana{
	{
		Name: "Kereta Gantung", Label: "Wahana", Color: "tosca",
		Text:     "Kabin gantung yang melintasi kawasan. Dari atas terlihat Danau Archipelago dan deretan anjungan di bawahnya.",
		TicketID: "kereta-gantung",
		Detail:   "Kereta gantung, yang di kawasan ini dikenal juga sebagai Skylift, membawa pengunjung melintasi TMII di kabin tertutup. Rutenya melewati atas Danau Archipelago, jadi dari kabin terlihat peta kepulauan Indonesia di danau itu beserta anjungan-anjungan di sekelilingnya. Ini cara paling cepat mendapat gambaran seluruh kawasan sebelum menjelajah dengan berjalan kaki.",
		Image:    "assets/kereta-gantung.jpg", Width: 1200, Height: 800,
	},
	{
		Name: "Teater IMAX Keong Mas", Label: "Wahana", Color: "anggrek",
		Text:     "Teater berbentuk keong emas dengan layar IMAX, memutar film budaya dan alam Indonesia.",
		TicketID: "teater-keong-mas",
		Detail:   "Bangunannya berbentuk keong emas raksasa, diambil dari dongeng Keong Mas. Di dalamnya ada teater dengan layar IMAX yang memutar film-film bertema budaya dan alam Indonesia. Bentuk bangunannya sendiri sudah jadi salah satu penanda paling dikenal di TMII, jadi banyak pengunjung berhenti berfoto di plazanya dulu.",
		Image:    "assets/keong-mas.jpg", Width: 1280, Height: 720,
	},
	{
		Name: "Istana Anak-Anak Indonesia", Label: "Wahana", Color: "kunyit",
		Text:   "Bangunan istana bergaya dongeng dengan area bermain dan kegiatan untuk anak.",
		Detail: "Istana bergaya dongeng dengan menara dan warna cerah, dibangun sebagai tempat bermain dan belajar anak. Di dalamnya ada area permainan dan kegiatan untuk anak, dan halamannya sering dipakai rombongan sekolah untuk berkumpul. Area ini dikunjungi dengan tiket masuk gerbang, tidak ada tiket terpisah untuknya di katalog situs ini.",
		Image:  "assets/istana-anak.jpg", Width: 960, Height: 720,
	},
	{
		Name: "Museum Indonesia", Label: "Museum", Color: "nila",
		Text:     "Museum etnografi bergaya Bali. Koleksinya pakaian adat, senjata tradisional, dan kerajinan dari berbagai daerah.",
		TicketID: "museum-indonesia",
		Detail:   "Museum etnografi di gedung bergaya Bali dengan gapura belah khasnya. Koleksinya merangkum budaya daerah-daerah di Indonesia: pakaian adat, senjata tradisional, alat musik, dan kerajinan. Cocok dikunjungi sebelum atau sesudah keliling anjungan, sebagai ringkasan sebelum melihat rumah adatnya satu per satu.",
		Image:    "assets/museum-indonesia.jpg", Width: 1280, Height: 720,
	},
	{
		Name: "Anjungan Daerah", Label: "Budaya", Color: "bata",
		Text:     "Rumah adat dari provinsi-provinsi di Indonesia, masing-masing memajang pakaian, alat musik, dan kerajinan daerahnya.",
		TicketID: "anjungan",
		Detail:   "Anjungan adalah kompleks rumah adat dari provinsi-provinsi di Indonesia, masing-masing dibangun mengikuti bentuk aslinya, seperti Rumah Gadang dari Sumatera Barat dan Rumah Tongkonan dari Sulawesi Selatan. Di tiap anjungan dipajang pakaian adat, alat musik, dan kerajinan daerahnya, dan halamannya sering dipakai untuk pertunjukan budaya.",
		Image:    "assets/rumah-gadang.jpg", Width: 960, Height: 1280,
	},
	{
		Name: "Taman Burung", Label: "Alam", Color: "daun",
		Text:   "Taman berkubah berisi burung-burung Indonesia, termasuk rangkong yang jadi salah satu penghuni khasnya.",
		Detail: "Taman berkubah yang menampung burung-burung dari berbagai daerah di Indonesia. Pengunjung berjalan di dalam kubahnya sementara burung-burung terbang dan hinggap di sekitar jalur jalan. Salah satu penghuni khasnya rangkong, burung berparuh besar yang fotonya tampil di kartu taman ini. Area ini dikunjungi dengan tiket masuk gerbang, tidak ada tiket terpisah untuknya di katalog situs ini.",
		Image:  "assets/taman-burung.jpg", Width: 1280, Height: 720,
	},
}

var PaymentMethods = []PaymentMethod{
	{ID: "qris", Name: "QRIS", Text: "Satu kode untuk semua aplikasi pembayaran yang mendukung QRIS."},
	{ID: "ewallet", Name: "Dompet digital", Text: "Bayar dari saldo dompet digital yang kamu pakai."},
	{ID: "transfer", Name: "Transfer bank", Text: "Kode pembayaran dikirim setelah pesanan dibuat."},
}

var PermissionCatalog = []PermissionItem{
	{Key: "dashboard", Label: "Panel admin (Ringkasan)"},
	{Key: "revenue", Label: "Lihat laporan & grafik pendapatan"},
	{Key: "users.read", Label: "Lihat pengguna"},
	{Key: "users.create", Label: "Tambah pengguna"},
	{Key: "users.update", Label: "Ubah pengguna"},
	{Key: "users.delete", Label: "Hapus pengguna"},
	{Key: "orders.read", Label: "Lihat pesanan"},
	{Key: "orders.update", Label: "Ubah pesanan"},
	{Key: "orders.delete", Label: "Hapus pesanan"},
	{Key: "scan", Label: "Pindai dan validasi tiket"},
	{Key: "logs", Label: "Lihat log pemindaian"},
	{Key: "roles.manage", Label: "Kelola peran"},
}

func AllPermissionKeys() []string {
	keys := make([]string, len(PermissionCatalog))
	for i, p := range PermissionCatalog {
		keys[i] = p.Key
	}
	return keys
}

func TicketByID(id string) (Ticket, bool) {
	for _, t := range Tickets {
		if t.ID == id {
			return t, true
		}
	}
	return Ticket{}, false
}
