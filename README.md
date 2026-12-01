# TMII Tiket

Situs pemesanan tiket Taman Mini Indonesia Indah dengan arsitektur terpisah: **Frontend React (Vite)** dan **Backend Go (Gin)** menggunakan **Cloud Firestore**.

## Tech Stack

- **Frontend (`frontend/`):** React, Vite, React Router, Axios, `jspdf`, `qrcode`, `html5-qrcode`, `firebase`
- **Backend (`backend/`):** Go (Gin), Firestore REST API v1, HMAC-SHA256 e-ticket, Midtrans Snap API, SMTP Email
- **Database:** Google Cloud Firestore (`users`, `roles`, `orders`, `tickets`, `scan_logs`, `sessions`, `password_resets`, `activity_logs`, `settings`)

## Prasyarat

- **Go** versi `1.19+` (pastikan `go env -w GO111MODULE=on`)
- **Node.js** versi `20+`

## Konfigurasi Environment

1. **Backend (`backend/.env`):** salin dari `backend/.env.example` dan sesuaikan:
   - `FIREBASE_PROJECT_ID`: ID project Firebase (mis. `ticketing-e6a23`)
   - `FIREBASE_CREDENTIALS_FILE`: path ke `serviceAccountKey.json` (opsional saat Firestore dalam test mode, wajib untuk produksi)
   - `MIDTRANS_SERVER_KEY` & `MIDTRANS_CLIENT_KEY`: kunci Midtrans Sandbox (jika kosong, otomatis membaca `data/settings.json` bila ada)
   - `TMII_MAIL_USER` & `TMII_MAIL_PASS`: akun SMTP Gmail (jika kosong, otomatis membaca `data/settings.json` bila ada)
2. **Frontend (`frontend/.env`):** salin dari `frontend/.env.example` dan isi konfigurasi `VITE_FIREBASE_*`.

## Cara Menjalankan

Jalankan backend dan frontend di dua terminal terpisah:

**1. Backend Go (`http://localhost:8000`)**
```powershell
cd backend
go run ./cmd/api
```

**2. Frontend React (`http://localhost:3000`)**
```powershell
cd frontend
npm install
npm run dev
```

Lalu buka **http://localhost:3000** di browser. Request ke `/api/*` otomatis diteruskan ke backend Go di port `8000`.

## Akun Pengelola Bawaan

Masuk melalui halaman **`/admin-login`**:

- **Super Admin:** `superadmin.nurdin@tmii.id` / `admin123`
- **Admin:** `admin.nurdin@tmii.id` / `admin123`
- **Scanner Gerbang:** `gerbang1@tmii.id` / `scan123` dan `istana@tmii.id` / `scan123`

*(Segera ganti kata sandi bawaan untuk pemakaian produksi.)*

## Struktur Folder Utama

```text
Ticketing/
├── backend/                # Server Go (Gin) + Firestore REST client
│   ├── cmd/api/main.go
│   ├── internal/
│   │   ├── catalog/        # Katalog tiket, wahana, metode pembayaran, izin peran
│   │   ├── config/         # Pembacaan .env & fallback settings.json
│   │   ├── firestore/      # Firestore REST v1 client + atomic commit
│   │   ├── handlers/       # Auth, Orders, Midtrans, Tickets/Scan, Admin
│   │   ├── middleware/     # CORS
│   │   └── services/       # Seed Firestore, HMAC QR crypto, SMTP mailer
│   ├── .env.example
│   └── go.mod
├── frontend/               # Aplikasi React + Vite
│   ├── public/assets/      # Gambar kawasan, wahana, dan logo partner bayar
│   ├── src/
│   │   ├── components/     # Layout (Header, Footer, PaymentModal) & OrderCard
│   │   ├── context/        # AppContext (config, catalog, cart, session, toast)
│   │   ├── lib/            # api.js, firebase.js, pdfTicket.js
│   │   ├── pages/          # Home, Tiket, Wahana, WahanaDetail, Pemesanan, CekPesanan, E-Tiket, Admin, Scan
│   │   └── styles/         # tokens, base, layout, components, pages, responsive, print
│   ├── .env.example
│   └── package.json
└── README.md
```
