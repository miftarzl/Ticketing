import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { guestContact, useApp } from "../context/AppContext";
import { apiRequest, formatIDR, formatVisitDate, visitorsText } from "../lib/api";
import { downloadTicketPDF } from "../lib/pdfTicket";

export function StatusTag({ status }) {
  if (status === "paid") return <span className="status-tag status-paid">Sudah dibayar</span>;
  if (status === "cancelled") return <span className="status-tag status-cancelled">Dibatalkan</span>;
  return <span className="status-tag status-unpaid">Belum dibayar</span>;
}

export function OrderCard({ order, showBuyer = false, onOrderUpdated }) {
  const { catalog, ticketById, getOrderTotal, openPayment, toast } = useApp();
  const navigate = useNavigate();
  const [remainingText, setRemainingText] = useState("--:--");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (order.status !== "unpaid" || !order.expiresAt) return undefined;
    const tick = () => {
      const diff = new Date(order.expiresAt).getTime() - Date.now();
      if (diff <= 0) {
        setRemainingText("00:00");
        if (onOrderUpdated) onOrderUpdated({ ...order, status: "cancelled" });
        return;
      }
      const mins = Math.floor(diff / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      setRemainingText(`${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [order, onOrderUpdated]);

  const itemsTitle = (order.items || [])
    .map((i) => `${ticketById(i.id)?.name || i.id}${i.timeSlot ? ` (${i.timeSlot})` : ""}`)
    .join(" dan ");

  const handleCancel = async () => {
    setBusy(true);
    try {
      const res = await apiRequest(`/api/orders/${order.code}/cancel`, {
        method: "POST",
        body: { contact: guestContact() },
      });
      toast("Pesanan dibatalkan.");
      if (onOrderUpdated) onOrderUpdated(res.order);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadPDF = async () => {
    try {
      await downloadTicketPDF(order, catalog.tickets);
      toast("PDF e-tiket berhasil diunduh.");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  return (
    <article className="card order-card">
      <div className="order-top">
        <div>
          <h3>{itemsTitle}</h3>
          <p className="order-meta">
            Kode {order.code}
            {order.isExample ? " (contoh)" : ""}, untuk {formatVisitDate(order.date)}, {visitorsText(order)}
            {showBuyer && order.buyer ? (
              <>
                <br />
                Pemesan: {order.buyer.name} ({order.buyer.email})
              </>
            ) : null}
          </p>
          <StatusTag status={order.status} />
          {order.status === "unpaid" && order.expiresAt && (
            <p className="pay-countdown">
              Sisa waktu pembayaran: <strong>{remainingText}</strong>
            </p>
          )}
        </div>
        <div className="order-total">{formatIDR(getOrderTotal(order))}</div>
      </div>

      <div className="order-actions">
        {order.status === "unpaid" ? (
          <>
            <button
              className="btn btn-accent"
              type="button"
              onClick={() => openPayment(order, (url) => navigate(url))}
            >
              Bayar sekarang
            </button>
            <button className="btn btn-ghost" type="button" disabled={busy} onClick={handleCancel}>
              {busy ? "Membatalkan..." : "Batalkan pesanan"}
            </button>
          </>
        ) : order.status === "paid" ? (
          <>
            <Link className="btn btn-primary" to={`/e-ticket?kode=${order.code}`}>
              Lihat e-tiket
            </Link>
            <button className="btn btn-ghost" type="button" onClick={handleDownloadPDF}>
              Unduh PDF
            </button>
          </>
        ) : (
          <span className="muted">Pesanan ini sudah dibatalkan.</span>
        )}
      </div>
    </article>
  );
}
