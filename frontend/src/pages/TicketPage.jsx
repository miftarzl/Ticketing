import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { guestContact, useApp } from "../context/AppContext";
import { apiRequest, formatIDR, formatVisitDate, visitorsText } from "../lib/api";
import { barcodeDataURL, downloadTicketPDF, qrImageDataURL } from "../lib/pdfTicket";

export function TicketPage() {
  const [params] = useSearchParams();
  const code = (params.get("kode") || "").toUpperCase();
  const { catalog, ticketById, getOrderTotal, toast } = useApp();

  const [order, setOrder] = useState(null);
  const [error, setError] = useState("");
  const [qrSrc, setQrSrc] = useState("");
  const [refreshIn, setRefreshIn] = useState(30);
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

  useEffect(() => {
    if (!order || order.status !== "paid") return undefined;
    let active = true;
    const fetchQR = async () => {
      try {
        const res = await apiRequest(`/api/orders/${order.code}/qr?contact=${encodeURIComponent(guestContact())}`);
        const dataUrl = await qrImageDataURL(res.token);
        if (active && dataUrl) {
          setQrSrc(dataUrl);
          setRefreshIn(res.refreshIn || 30);
        }
      } catch {
        const fallback = await qrImageDataURL(order.qrPayload || order.code);
        if (active && fallback) setQrSrc(fallback);
      }
    };
    fetchQR();
    const timer = setInterval(() => {
      setRefreshIn((prev) => {
        if (prev <= 1) {
          fetchQR();
          return 30;
        }
        return prev - 1;
      });
    }, 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [order]);

  if (error) {
    return (
      <div className="container">
        <div className="card empty-state">
          <h1>E-tiket tidak bisa dibuka</h1>
          <p>{error}</p>
          <Link className="btn btn-primary" to="/cek-pesanan">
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
          <Link className="btn btn-primary" to="/cek-pesanan">
            Kembali ke Cek Pesanan
          </Link>
        </div>
      </div>
    );
  }

  const scanCode = order.ticket?.scanCode || order.ticket?.id || order.code;
  const barcodeSrc = barcodeDataURL(scanCode);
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
          <span className="status-tag status-paid">Sudah dibayar</span>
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
              <div><dt>ID Tiket</dt><dd>{order.ticket?.id || "-"}</dd></div>
              <div><dt>Total bayar</dt><dd>{formatIDR(getOrderTotal(order))}</dd></div>
            </dl>
          </div>

          <div className="qr-box">
            {qrSrc ? (
              <img src={qrSrc} alt={`Kode QR untuk pesanan ${order.code}`} style={{ width: 220, height: 220, margin: "0 auto" }} />
            ) : (
              <p className="muted">Membuat QR...</p>
            )}
            <p className="small muted" style={{ marginTop: 8 }}>
              QR dinamis diperbarui otomatis dalam <strong>{refreshIn} detik</strong>
            </p>
            {barcodeSrc && (
              <img src={barcodeSrc} alt={`Barcode ${scanCode}`} style={{ margin: "12px auto 0", maxWidth: "100%" }} />
            )}
            <p className="small muted" style={{ marginTop: 8 }}>
              Kode pindai cadangan: <strong>{scanCode}</strong>
            </p>
          </div>
        </div>
      </article>
    </div>
  );
}
