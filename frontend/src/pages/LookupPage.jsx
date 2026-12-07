import { useState } from "react";
import { OrderCard } from "../components/OrderCard";
import { rememberGuestContact, useApp } from "../context/AppContext";
import { apiRequest, validateEmail, validateWhatsApp } from "../lib/api";

export function LookupPage() {
  const { toast } = useApp();
  const [contact, setContact] = useState("");
  const [code, setCode] = useState("");
  const [status, setStatus] = useState("idle"); // idle | loading | found | notfound
  const [orders, setOrders] = useState([]);
  const [errors, setErrors] = useState({});

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanCode = code.trim().toUpperCase();
    const cleanContact = contact.trim().toLowerCase();
    const nextErr = {};
    if (!validateEmail(cleanContact) && !validateWhatsApp(cleanContact)) {
      nextErr.contact = "Isi nomor WhatsApp atau email yang dipakai saat memesan.";
    }
    if (cleanCode && !/^TMII-\d{4}-\d{4}$/.test(cleanCode)) {
      nextErr.code = "Format kode pesanan: TMII-2026-0000 (atau kosongkan).";
    }
    setErrors(nextErr);
    if (Object.keys(nextErr).length > 0) return;

    setStatus("loading");
    try {
      const params = new URLSearchParams({ contact: cleanContact });
      if (cleanCode) params.set("code", cleanCode);
      const res = await apiRequest(`/api/orders/lookup?${params.toString()}`);
      rememberGuestContact(cleanContact);
      setOrders(res.orders || []);
      setStatus("found");
    } catch (err) {
      setOrders([]);
      setStatus("notfound");
      toast(err.message, "error");
    }
  };

  return (
    <div className="container">
      <div className="page-head">
        <h1>Cek Pesanan</h1>
        <p>Masukkan email atau nomor WhatsApp yang dipakai saat memesan. Kode pesanan bersifat opsional.</p>
      </div>
      <div className="two-column">
        <form className="card card-pad" onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="lookup-contact">Email atau WhatsApp pemesan</label>
            <input
              id="lookup-contact"
              type="text"
              placeholder="nama@email.com atau 08xxxxxxxxxx"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              autoComplete="email"
            />
            {errors.contact && <span className="error">{errors.contact}</span>}
          </div>
          <div className="field">
            <label htmlFor="lookup-code">Kode pesanan (opsional)</label>
            <input
              id="lookup-code"
              type="text"
              placeholder="Kosongkan untuk lihat semua pesananmu"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="off"
            />
            {errors.code && <span className="error">{errors.code}</span>}
          </div>
          <button className="btn btn-primary" type="submit" disabled={status === "loading"}>
            {status === "loading" ? "Mencari..." : "Cari pesanan"}
          </button>
        </form>

        <section aria-live="polite">
          {status === "idle" && (
            <div className="card empty-state">
              <h3>Belum ada pencarian</h3>
              <p>
                Hasil pencarian akan tampil di sini. Untuk contoh, masukkan email <strong>nama@email.com</strong>.
              </p>
            </div>
          )}
          {status === "loading" && (
            <div className="card card-pad" role="status">
              <h3>Sedang memuat</h3>
              <p className="muted">Mengambil pesanan kamu dari Firestore lewat server Go...</p>
            </div>
          )}
          {status === "notfound" && (
            <div className="card empty-state" role="alert">
              <h3>Pesanan tidak ditemukan</h3>
              <p>Tidak ada pesanan yang cocok dengan email/WhatsApp tersebut.</p>
            </div>
          )}
          {status === "found" && orders.length > 0 && (
            <div style={{ display: "grid", gap: 16 }}>
              {orders.map((ord) => (
                <OrderCard
                  key={ord.code}
                  order={ord}
                  showBuyer
                  onOrderUpdated={(updated) =>
                    setOrders((prev) => prev.map((x) => (x.code === updated.code ? updated : x)))
                  }
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
