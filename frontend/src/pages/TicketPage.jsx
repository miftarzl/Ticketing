import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { guestContact, useApp } from "../context/AppContext";
import { apiRequest, formatIDR, formatVisitDate, visitorsText } from "../lib/api";
import { downloadTicketPDF, qrImageDataURL } from "../lib/pdfTicket";

export function TicketPage() {
  const [params] = useSearchParams();
  const code = (params.get("kode") || "").toUpperCase();
  const { catalog, ticketById, getOrderTotal, toast } = useApp();

  const [order, setOrder] = useState(null);
  const [error, setError] = useState("");
  const [qrSrc, setQrSrc] = useState("");
  const [resending, setResending] = useState(false);

  const loadOrder = async () => {
    try {
      const res = await apiRequest(`/api/orders/${code}?contact=${encodeURIComponent(guestContact())}`);
      setOrder(res.order);
      setError("");
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    if (!code) {
      setError("Kode pesanan tidak ada.");
      return;
    }
    loadOrder();
  }, [code]);

  const ticketCode = order?.ticket?.scanCode || order?.ticket?.id || order?.code || "";

  useEffect(() => {
    if (!order || order.status !== "paid") return undefined;
    let active = true;
    qrImageDataURL(ticketCode).then((dataUrl) => {
      if (active && dataUrl) setQrSrc(dataUrl);
    });
    return () => {
      active = false;
    };
  }, [order, ticketCode]);

  if (error) {
    return (
      <div className="container">
        <div className="card empty-state">
          <h1>E-tiket tidak bisa dibuka</h1>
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
          <p className="muted">Memuat e-tiket...</p>
        </div>
      </div>
    );
  }

  if (order.status !== "paid") {
    return (
      <div className="container">
        <div className="card empty-state">
          <h1>E-tiket belum tersedia</h1>
          <p>Pesanan {order.code} belum selesai dibayar.</p>
          <Link className="btn btn-primary" to="/check-order">
            Kembali ke Cek Pesanan
          </Link>
        </div>
      </div>
    );
  }

  const itemsText = (order.items || [])
    .map((it) => `${it.qty} x ${ticketById(it.id)?.name || it.id}${it.timeSlot ? ` (${it.timeSlot})` : ""}`)
    .join(" dan ");

  const handleResend = async () => {
    setResending(true);
    try {
      const res = await apiRequest(`/api/orders/${order.code}/resend-email`, {
        method: "POST",
        body: { contact: guestContact() },
      });
      setOrder(res.order);
      toast(`E-tiket dikirim ulang ke ${order.buyer?.email}.`);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="container">
      <div className="page-head ticket-page-head">
        <div>
          <h1>E-Tiket TMII</h1>
          <p>Simpan halaman ini atau unduh PDF. Tunjukkan QR code di gerbang masuk.</p>
        </div>
        <div className="ticket-head-actions">
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => downloadTicketPDF(order, catalog.tickets).catch((e) => toast(e.message, "error"))}
          >
            Unduh PDF
          </button>
          <button className="btn btn-outline" type="button" disabled={resending} onClick={handleResend}>
            {resending ? "Mengirim..." : "Kirim ulang ke email"}
          </button>
        </div>
      </div>

      <article className="card ticket-sheet">
        <div className="ticket-sheet-head">
          <div>
            <strong>TMII Tiket</strong>
            <p style={{ margin: "4px 0 0" }}>
              Kode pesanan <strong>{order.code}</strong>
              {order.isExample ? " (contoh)" : ""}
            </p>
          </div>
        </div>

        <div className="ticket-sheet-body">
          <div>
            <h2 style={{ marginBottom: 14 }}>{itemsText}</h2>
            <dl className="ticket-details">
              <div><dt>Tanggal kunjungan</dt><dd>{formatVisitDate(order.date)}</dd></div>
              <div><dt>Jumlah pengunjung</dt><dd>{visitorsText(order)}</dd></div>
              <div><dt>Nama pemesan</dt><dd>{order.buyer?.name}</dd></div>
              <div><dt>Nomor WhatsApp</dt><dd>{order.buyer?.whatsapp}</dd></div>
              <div><dt>Email</dt><dd>{order.buyer?.email}</dd></div>
              <div><dt>Status email</dt><dd>{order.emailStatus}</dd></div>
              <div><dt>Kode Tiket</dt><dd>{order.ticket?.scanCode || order.ticket?.id || order.code}</dd></div>
              <div><dt>Total bayar</dt><dd>{formatIDR(getOrderTotal(order))}</dd></div>
            </dl>
          </div>

          <div className="qr-box">
            {qrSrc ? (
              <img src={qrSrc} alt={`Kode QR untuk pesanan ${order.code}`} style={{ width: 220, height: 220, margin: "0 auto" }} />
            ) : (
              <p className="muted">Membuat QR...</p>
            )}
          </div>
        </div>
      </article>
    </div>
  );
}
