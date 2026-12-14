# TMII Ticketing

Aplikasi pemesanan tiket Taman Mini Indonesia Indah (TMII). Repository ini menyediakan dua implementasi pengembangan:

- **Implementasi utama:** frontend React/Vite dan backend Go/Gin dengan Google Cloud Firestore.
- **Implementasi legacy:** situs statis dan server Node.js dengan SQLite.

Gunakan implementasi React + Go untuk pengembangan aktif.

> Harga, jadwal, dan data di proyek ini adalah contoh untuk keperluan pengembangan, bukan data resmi TMII.

## Fitur

**Untuk pengunjung**

- Beranda dengan rute kunjungan, peta kawasan, fasilitas, lokasi, dan partner pembayaran
- Katalog tiket berfoto per tipe tiket, halaman Wahana dengan detail tiap wahana
- Pemesanan sebagai tamu tanpa daftar dan tanpa masuk, cukup nama, nomor WhatsApp, dan email
- Tanggal kunjungan dan jumlah pengunjung dipilih di halaman pemesanan
- Batas waktu bayar 10 menit, pesanan otomatis batal bila lewat
- Pembayaran lewat Midtrans (QRIS, dompet digital, transfer bank, kartu)
- E-tiket berisi QR bertanda tangan digital dan kode pindai, bisa diunduh sebagai PDF dan dikirim ke email pemesan
- Cek pesanan dengan kode pesanan + nomor WhatsApp atau email
- Halaman loyalitas dan partner

**Untuk petugas dan pengelola**

- Halaman pindai tiket (`/scan`) dengan validasi tanda tangan, status lunas, status tiket, dan tanggal kunjungan; tiket hanya bisa dipakai sekali
- Pemindaian saat koneksi terbatas: data tiket hari itu disinkronkan saat online, check-in offline tersimpan di perangkat lalu dikirim saat koneksi pulih
- Panel pengelola dengan sistem peran berbasis izin: Super Admin, Admin, Manajer, Customer Service, Scanner, dan peran buatan sendiri
- Laporan pendapatan dan unduh CSV
- Lupa kata sandi pengunjung lewat email, kata sandi staf diatur ulang oleh Super Admin

## Teknologi

### React + Go

- Frontend: React, Vite, React Router, Tailwind CSS, Axios, Firebase, jsPDF, QRCode, dan html5-qrcode
- Backend: Go, Gin, Firestore REST API v1, HMAC-SHA256 untuk e-tiket, Midtrans Snap, dan SMTP
- Database: Google Cloud Firestore

### Node.js legacy

- Server: Node.js dengan modul `node:http` dan `node:sqlite`
- Frontend: HTML, CSS, dan JavaScript statis
- Database: `data/tmii.db`

## Prasyarat

- Node.js 22 atau lebih baru untuk kedua varian frontend dan server legacy
- npm
- Go 1.19 atau lebih baru untuk backend Go
- Project Google Cloud/Firestore untuk backend Go

## Menjalankan Implementasi Utama

1. Salin konfigurasi contoh:

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

2. Isi `backend/.env`:

```dotenv
PORT=8000
FIREBASE_PROJECT_ID=your-firebase-project-id
FIREBASE_API_KEY=your-firebase-web-api-key
FIREBASE_CREDENTIALS_FILE=serviceAccountKey.json
TMII_TICKET_SECRET=change-this-to-a-random-secret
ACCOUNTS_ENABLED=true
FRONTEND_URL=http://localhost:5173
APP_ENV=development
PARTNER_ALLOW_INSECURE_HTTP=false

MIDTRANS_SERVER_KEY=your-midtrans-server-key
MIDTRANS_CLIENT_KEY=your-midtrans-client-key
MIDTRANS_IS_PRODUCTION=false

TMII_MAIL_USER=your-email@example.com
TMII_MAIL_PASS=your-email-app-password
TMII_MAIL_HOST=smtp.gmail.com
TMII_MAIL_PORT=465
```

Untuk tes integrasi partner HTTP di lingkungan development saja, ubah `PARTNER_ALLOW_INSECURE_HTTP=true` di `backend/.env` dan restart backend. Ini mengirim API Key dan HMAC Secret tanpa enkripsi; gunakan kredensial tes sementara saja, jangan aktifkan di production.

Jika memakai service account, letakkan berkas JSON di `backend/serviceAccountKey.json` atau isi `FIREBASE_CREDENTIALS_FILE` dengan path yang valid. Jangan memasukkan berkas kredensial ke Git.

3. Isi `frontend/.env` dengan konfigurasi web Firebase yang sesuai:

```dotenv
VITE_API_BASE_URL=
VITE_FIREBASE_API_KEY=your-firebase-web-api-key
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-firebase-project-id
VITE_FIREBASE_STORAGE_BUCKET=your-project.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=your-messaging-sender-id
VITE_FIREBASE_APP_ID=your-app-id
```

4. Jalankan backend Go pada terminal pertama:

```powershell
cd backend
go mod download
go run ./cmd/api
```

Backend tersedia di `http://localhost:8000`. Endpoint kesehatan: `http://localhost:8000/api/health`.

5. Jalankan frontend pada terminal kedua:

```powershell
cd frontend
npm install
npm run dev
```

Buka `http://localhost:5173`. Vite meneruskan permintaan `/api/*` ke backend Go. Port Vite dikunci agar tidak berpindah diam-diam jika sedang digunakan.

### Pemindaian saat koneksi terbatas

Saat masih online, petugas scanner masuk ke `/scan` lalu pilih **Sinkronkan data tiket** untuk mengunduh daftar tiket aktif dan lunas hari itu. Jika koneksi terputus, halaman yang sudah dibuka dapat mencocokkan QR/kode pindai dan menyimpan check-in di perangkat. Check-in tersebut berstatus sementara sampai dikirim ke server saat koneksi pulih; konflik, seperti tiket yang sudah dipakai di gerbang lain, harus diperiksa petugas.

Data tiket offline berlaku 72 jam dan hanya untuk tanggal kunjungan saat disiapkan. Pemindaian offline dapat mengizinkan masuk sebelum server mengonfirmasi, sehingga beberapa gerbang yang sama-sama offline tidak bisa mencegah tiket yang sama dipakai di gerbang berbeda. Gunakan perangkat scanner yang tepercaya, siapkan data sebelum koneksi putus, dan sinkronkan check-in sesegera mungkin. Aplikasi perlu pernah dibuka online pada browser/perangkat yang sama agar halaman pemindai tersimpan untuk dibuka kembali saat offline.

## Perintah Pengembangan

### Frontend

```powershell
cd frontend
npm run dev
npm run build
npm run preview
npm run lint
npm test
```

### Backend

```powershell
cd backend
go test ./...
go build ./cmd/api
```

## Menjalankan Implementasi Legacy

Terminal legacy memakai halaman HTML dan API Node.js:

```powershell
npm install
npm start
```

Server legacy tersedia di `http://localhost:3000` dan menyimpan data lokal di `data/tmii.db`.

Konfigurasi Midtrans dan SMTP dapat diatur melalui environment variable yang sama seperti backend Go. Jika environment variable tidak tersedia, server legacy juga dapat membaca `data/settings.json`.

## Akun Pengelola Seed

Backend Go membuat akun pengelola bawaan saat startup jika akun belum ada:

| Peran | Email | Kata sandi bawaan |
|---|---|---|
| Super Admin | `superadmin.nurdin@tmii.id` | `admin123` |
| Admin | `admin.nurdin@tmii.id` | `admin123` |
| Scanner | `gerbang1@tmii.id` | `scan123` |
| Scanner | `istana@tmii.id` | `scan123` |

Masuk melalui `/admin-login`. Ganti semua kata sandi bawaan sebelum memakai aplikasi secara produksi.

## Struktur Utama

```text
Ticketing/
├── backend/                 # Backend Go/Gin dan integrasi Firestore
│   ├── cmd/api/             # Entry point server
│   ├── internal/            # Konfigurasi, Firestore, handler, middleware, dan service
│   ├── .env.example
│   └── go.mod
├── frontend/                # Frontend React/Vite
│   ├── public/
│   ├── src/
│   ├── .env.example
│   └── package.json
├── src/                     # Modul implementasi situs legacy
├── data/                    # Data SQLite dan pengaturan legacy
├── server.js                # Server Node.js legacy
├── package.json
└── assets/                  # Aset gambar bersama
```

## Menjalankan dengan Docker Compose

Siapkan dulu `backend/.env` seperti pada bagian implementasi utama, lalu dari folder utama repository:

```bash
docker compose up -d --build
```

Frontend tersedia di `http://localhost:3017`. Backend berjalan di jaringan internal Compose pada port 8000 dan tidak dibuka langsung ke host; kesehatannya dipantau lewat healthcheck ke `/api/health`. Kredensial Firebase service account dibaca dari folder `backend/credentials/` yang dipasang hanya-baca ke kontainer backend. Berhentikan dengan `docker compose down`.

## Produksi

- Gunakan secret yang unik untuk `TMII_TICKET_SECRET`, Midtrans, SMTP, dan Firebase service account.
- Jangan commit `.env`, service account JSON, atau berkas pembayaran pada repository.
- Atur `MIDTRANS_IS_PRODUCTION=true` hanya setelah kredensial produksi tersedia.
- Jalankan build frontend melalui `npm run build` dan servis folder `frontend/dist` dari hosting static atau reverse proxy.
