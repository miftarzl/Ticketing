import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { guestContact, useApp } from "../context/AppContext";
import { apiRequest, formatIDR, formatVisitDate, visitorsText } from "../lib/api";
import { downloadTicketPDF } from "../lib/pdfTicket";

export function SuccessPage() {
  const [params] = useSearchParams();
  const code = (params.get("kode") || "").toUpperCase();
  const { catalog, getOrderTotal, toast } = useApp();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!code) {
      setError("Kode pesanan tidak ada.");
      return;
    }
    apiRequest(`/api/orders/${code}?contact=${encodeURIComponent(guestContact())}`)
      .then((res) => setOrder(res.order))
      .catch((err) => setError(err.message));
  }, [code]);

  if (error) {
    return (
      <div className="container">
        <div className="card empty-state">
          <h1>Pesanan tidak ditemukan</h1>
          <p>{error}</p>
          <Link className="btn btn-primary" to="/check-order">
            Cek Pesanan
          </Link>
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="container">
        <div className="card card-pad">
          <p className="muted">Memuat ringkasan pembayaran...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="confetti-layer" aria-hidden="true">
        {Array.from({ length: 18 }, (_, i) => (
          <span
            key={i}
            className="confetti-piece"
            style={{
              left: `${(i * 19) % 100}%`,
              background: ["#178a50", "#d98e00", "#ce4b1d", "#2f5da8", "#0b8585"][i % 5],
              animationDelay: `${(i % 6) * 0.12}s`,
            }}
          />
        ))}
      </div>
      <div className="success-wrap">
        <div className="success-badge" aria-hidden="true">
          &#10003;
        </div>
        <h1>Pembayaran berhasil</h1>
        <p>E-tiket kamu sudah siap. Tunjukkan kode QR di gerbang masuk TMII pada hari kunjungan.</p>

        <div className="card card-pad success-card">
          <div className="summary-list">
            <div className="summary-row">
              <span>Kode pesanan</span>
              <span>{order.code}</span>
            </div>
            <div className="summary-row">
              <span>Tanggal kunjungan</span>
              <span>{formatVisitDate(order.date)}</span>
            </div>
            <div className="summary-row">
              <span>Pengunjung</span>
              <span>{visitorsText(order)}</span>
            </div>
            <div className="summary-row">
              <span>Status kirim email</span>
              <span>{order.emailStatus}</span>
            </div>
            <div className="summary-row total">
              <span>Total dibayar</span>
              <span>{formatIDR(getOrderTotal(order))}</span>
            </div>
          </div>
        </div>

        <div className="success-actions">
          <Link className="btn btn-primary" to={`/e-ticket?kode=${order.code}`}>
            Buka e-tiket
          </Link>
          <button
            className="btn btn-outline"
            type="button"
            onClick={() => downloadTicketPDF(order, catalog.tickets).catch((e) => toast(e.message, "error"))}
          >
            Unduh PDF
          </button>
          <Link className="btn btn-ghost" to="/check-order">
            Cek Pesanan
          </Link>
        </div>
      </div>
    </div>
  );
}
