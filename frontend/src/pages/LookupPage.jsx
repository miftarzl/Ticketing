import { useState } from "react";
import { OrderCard } from "../components/OrderCard";
import { rememberGuestContact, useApp } from "../context/AppContext";
import { apiRequest, validateEmail, validateWhatsApp } from "../lib/api";

export function LookupPage() {
  const { toast } = useApp();
  const [code, setCode] = useState("");
  const [contact, setContact] = useState("");
  const [status, setStatus] = useState("idle"); // idle | loading | found | notfound
  const [order, setOrder] = useState(null);
  const [errors, setErrors] = useState({});

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanCode = code.trim().toUpperCase();
    const cleanContact = contact.trim().toLowerCase();
    const nextErr = {};
    if (!/^TMII-\d{4}-\d{4}$/.test(cleanCode)) {
      nextErr.code = "Kode pesanan formatnya TMII-2026-0000.";
    }
    if (!validateEmail(cleanContact) && !validateWhatsApp(cleanContact)) {
      nextErr.contact = "Isi nomor WhatsApp atau email yang dipakai saat memesan.";
    }
    setErrors(nextErr);
    if (Object.keys(nextErr).length > 0) return;

    setStatus("loading");
    try {
      const res = await apiRequest(`/api/orders/${cleanCode}?contact=${encodeURIComponent(cleanContact)}`);
      rememberGuestContact(cleanContact);
      setOrder(res.order);
      setStatus("found");
    } catch (err) {
      setOrder(null);
      setStatus("notfound");
      toast(err.message, "error");
    }
  };

  return (
    <div className="container">
      <div className="page-head">
        <h1>Cek Pesanan</h1>
        <p>Masukkan kode pesanan dan nomor WhatsApp atau email yang dipakai saat memesan.</p>
      </div>
      <div className="two-column">
        <form className="card card-pad" onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="lookup-code">Kode pesanan</label>
            <input
              id="lookup-code"
              type="text"
              placeholder="Contoh TMII-2026-0000"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="off"
            />
            {errors.code && <span className="error">{errors.code}</span>}
          </div>
          <div className="field">
            <label htmlFor="lookup-contact">WhatsApp atau email pemesan</label>
            <input
              id="lookup-contact"
              type="text"
              placeholder="08xxxxxxxxxx atau nama@email.com"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              autoComplete="email"
            />
            {errors.contact && <span className="error">{errors.contact}</span>}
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
                Hasil pencarian akan tampil di sini. Untuk contoh, gunakan kode <strong>TMII-2026-0000</strong> dengan kontak{" "}
                <strong>nama@email.com</strong>.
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
              <p>Kode atau kontak ini tidak cocok dengan pesanan mana pun. Periksa ejaan kode di e-tiket kamu, lalu coba lagi.</p>
            </div>
          )}
          {status === "found" && order && (
            <OrderCard order={order} showBuyer onOrderUpdated={(updated) => setOrder(updated)} />
          )}
        </section>
      </div>
    </div>
  );
}
