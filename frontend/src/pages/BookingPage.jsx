import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { rememberGuestContact, useApp } from "../context/AppContext";
import { apiRequest, formatIDR, formatVisitDate, todayJakarta, validateEmail, validateWhatsApp, visitorsText } from "../lib/api";

export function BookingPage() {
  const {
    config,
    catalog,
    cart,
    updateCart,
    cartEntries,
    cartSubtotal,
    visitorCount,
    setTicketQty,
    setTicketSlot,
    removeTicket,
    clearCart,
    siteUser,
    openPayment,
    toast,
  } = useApp();
  const navigate = useNavigate();

  const today = todayJakarta();
  const visitDate = cart.date && cart.date >= today ? cart.date : today;
  const serviceFee = config.serviceFee || 5000;

  const pkgEntry = cartEntries.find((e) => e.ticket.category === "paket");
  const pkgCap = pkgEntry
    ? {
        adults: (pkgEntry.ticket.capacityAdults || 0) * pkgEntry.qty,
        children: (pkgEntry.ticket.capacityChildren || 0) * pkgEntry.qty,
      }
    : null;

  const visitorsLabel = pkgCap ? `${pkgCap.adults} dewasa, ${pkgCap.children} anak` : visitorsText(cart);

  const [buyerName, setBuyerName] = useState(siteUser?.name || "");
  const [buyerWA, setBuyerWA] = useState(siteUser?.whatsapp || "");
  const [buyerEmail, setBuyerEmail] = useState(siteUser?.email || "");
  const [paymentMethod, setPaymentMethod] = useState(catalog.paymentMethods?.[0]?.id || "qris");
  const [availability, setAvailability] = useState({});
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest(`/api/rentals/availability?date=${encodeURIComponent(visitDate)}`)
      .then((res) => {
        if (active) setAvailability(res.availability || {});
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [visitDate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!cartEntries.length) {
      toast("Keranjang masih kosong.", "error");
      return;
    }
    const nextErrors = {};
    if (!visitDate || visitDate < today) nextErrors.date = "Pilih tanggal kunjungan hari ini atau sesudahnya.";
    if (buyerName.trim().length < 2) nextErrors.name = "Isi nama lengkap.";
    if (!validateWhatsApp(buyerWA)) nextErrors.whatsapp = "Isi nomor WhatsApp yang benar, diawali 08 atau 628.";
    if (!validateEmail(buyerEmail)) nextErrors.email = "Isi alamat email yang benar.";

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      toast("Periksa kembali data pemesanan.", "error");
      return;
    }

    const adults = pkgCap ? pkgCap.adults : Number(cart.adults) || 0;
    const children = pkgCap ? pkgCap.children : Number(cart.children) || 0;
    const totalVisitors = adults + children;

    setSubmitting(true);
    try {
      const items = cartEntries.map(({ ticket, qty }) => ({
        id: ticket.id,
        qty: ticket.perPerson ? totalVisitors : qty,
        ...(ticket.requiresSlot ? { timeSlot: cart.slots?.[ticket.id] || catalog.timeSlots?.[0] || "09:00" } : {}),
      }));
      const cleanWA = buyerWA.trim();
      const res = await apiRequest("/api/orders", {
        method: "POST",
        body: {
          date: visitDate,
          adults,
          children,
          items,
          buyer: {
            name: buyerName.trim(),
            whatsapp: cleanWA,
            email: buyerEmail.trim().toLowerCase(),
          },
          paymentMethod,
        },
      });
      rememberGuestContact(cleanWA);
      clearCart();
      toast("Pesanan dibuat dan tersimpan di Firestore. Selesaikan pembayaran untuk menerima e-tiket.");
      await openPayment(res.order, (url) => navigate(url));
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSubmitting(false);
    }
  };

  const countOptions = Array.from({ length: 11 }, (_, i) => i);

  return (
    <div className="container">
      <div className="page-head">
        <h1>Data pemesanan</h1>
        <p>
          <span>{visitorsLabel}</span>.{" "}
          {pkgCap
            ? "Jumlah pengunjung mengikuti isi Paket Paspor Keluarga; tanggal kunjungan dipilih di formulir bawah ini."
            : "Tanggal kunjungan dan jumlah pengunjung dipilih di formulir bawah ini."}{" "}
          <span className="example-note">Harga contoh untuk mockup, bukan harga resmi TMII.</span>
        </p>
      </div>

      <form onSubmit={handleSubmit} noValidate>
        <div className="two-column">
          <div className="checkout-stack">
            <section className="card card-pad" aria-labelledby="tickets-chosen">
              <h2 id="tickets-chosen">Tiket yang dipilih</h2>
              <div className="checkout-items">
                {!cartEntries.length ? (
                  <p className="muted">
                    Keranjang masih kosong. <Link to="/tickets">Pilih tiket dulu</Link>.
                  </p>
                ) : (
                  cartEntries.map(({ ticket, qty }) =>
                    ticket.perPerson ? (
                      <div key={ticket.id} className="checkout-item">
                        <div>
                          <strong>{ticket.name}</strong>
                          <span>
                            {formatIDR(ticket.price)} per orang x {visitorCount} pengunjung
                          </span>
                        </div>
                        <button className="btn btn-ghost" type="button" onClick={() => removeTicket(ticket.id)}>
                          Hapus
                        </button>
                        <strong>{formatIDR(ticket.price * visitorCount)}</strong>
                      </div>
                    ) : (
                      <div key={ticket.id} className="checkout-item" style={{ flexWrap: "wrap" }}>
                        <div>
                          <strong>{ticket.name}</strong>
                          <span>
                            {formatIDR(ticket.price)} per {ticket.unit}
                          </span>
                          {ticket.requiresSlot && (
                            <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                              <label className="small" htmlFor={`slot-${ticket.id}`}>
                                Jam main:
                              </label>
                              <select
                                id={`slot-${ticket.id}`}
                                value={cart.slots?.[ticket.id] || catalog.timeSlots?.[0] || "09:00"}
                                onChange={(e) => setTicketSlot(ticket.id, e.target.value)}
                                style={{ padding: "4px 8px", borderRadius: 6, border: "1px solid var(--line)" }}
                              >
                                {(catalog.timeSlots || []).map((s) => (
                                  <option key={s} value={s}>
                                    {s} WIB
                                  </option>
                                ))}
                              </select>
                              <span className="small muted">
                                Tersisa:{" "}
                                <strong>
                                  {availability[ticket.id]?.[cart.slots?.[ticket.id] || catalog.timeSlots?.[0] || "09:00"] ??
                                    ticket.defaultStock ??
                                    0}
                                </strong>{" "}
                                unit
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="qty-control">
                          <button type="button" onClick={() => setTicketQty(ticket.id, qty - 1)}>
                            -
                          </button>
                          <output>{qty}</output>
                          <button type="button" onClick={() => setTicketQty(ticket.id, qty + 1)}>
                            +
                          </button>
                        </div>
                        <strong>{formatIDR(ticket.price * qty)}</strong>
                      </div>
                    ),
                  )
                )}
              </div>
            </section>

            <section className="card card-pad" aria-labelledby="visit-date-title">
              <h2 id="visit-date-title">Tanggal kunjungan</h2>
              <div className="field">
                <label htmlFor="visit-date">Tanggal kunjungan</label>
                <input
                  id="visit-date"
                  type="date"
                  min={today}
                  value={visitDate}
                  onChange={(e) => updateCart({ date: e.target.value })}
                />
                {errors.date && <span className="error">{errors.date}</span>}
              </div>
            </section>

            {!pkgCap && (
              <section className="card card-pad" aria-labelledby="visitors-title">
                <h2 id="visitors-title">Pengunjung</h2>
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="visitor-adults">Dewasa</label>
                    <select
                      id="visitor-adults"
                      value={cart.adults}
                      onChange={(e) => updateCart({ adults: Number(e.target.value) })}
                    >
                      {countOptions.slice(1).map((n) => (
                        <option key={n} value={n}>
                          {n} orang
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="visitor-children">Anak</label>
                    <select
                      id="visitor-children"
                      value={cart.children}
                      onChange={(e) => updateCart({ children: Number(e.target.value) })}
                    >
                      {countOptions.map((n) => (
                        <option key={n} value={n}>
                          {n} orang
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <p className="small muted">
                  Jumlah ini berlaku untuk semua tiket di pesanan ini dan menjadi dasar petugas memvalidasi e-tiket.
                </p>
              </section>
            )}

            <section className="card card-pad" aria-labelledby="buyer-title">
              <h2 id="buyer-title">Data pemesan</h2>
              <div className="field">
                <label htmlFor="buyer-name">Nama lengkap</label>
                <input
                  id="buyer-name"
                  type="text"
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  placeholder="Nama sesuai KTP"
                />
                {errors.name && <span className="error">{errors.name}</span>}
              </div>
              <div className="field">
                <label htmlFor="buyer-wa">Nomor WhatsApp</label>
                <input
                  id="buyer-wa"
                  type="tel"
                  value={buyerWA}
                  onChange={(e) => setBuyerWA(e.target.value)}
                  placeholder="08xxxxxxxxxx"
                />
                {errors.whatsapp && <span className="error">{errors.whatsapp}</span>}
              </div>
              <div className="field">
                <label htmlFor="buyer-email">Email (e-tiket dikirim ke sini)</label>
                <input
                  id="buyer-email"
                  type="email"
                  value={buyerEmail}
                  onChange={(e) => setBuyerEmail(e.target.value)}
                  placeholder="nama@email.com"
                />
                {errors.email && <span className="error">{errors.email}</span>}
              </div>
            </section>

            <section className="card card-pad" aria-labelledby="payment-method-title">
              <h2 id="payment-method-title">Metode pembayaran</h2>
              {catalog.paymentMethods.map((pm) => (
                <label key={pm.id} className="radio-card">
                  <input
                    type="radio"
                    name="paymentMethod"
                    value={pm.id}
                    checked={paymentMethod === pm.id}
                    onChange={() => setPaymentMethod(pm.id)}
                  />
                  <div>
                    <strong>{pm.name}</strong>
                    <span>{pm.text}</span>
                  </div>
                </label>
              ))}
            </section>
          </div>

          <aside>
            <div className="card card-pad summary-box">
              <h2>Ringkasan</h2>
              <div className="summary-list">
                <div className="summary-row">
                  <span>Tanggal kunjungan</span>
                  <span>{formatVisitDate(visitDate)}</span>
                </div>
                <div className="summary-row">
                  <span>Pengunjung</span>
                  <span>{visitorsLabel}</span>
                </div>
                <div className="summary-row">
                  <span>Subtotal tiket</span>
                  <span>{formatIDR(cartSubtotal)}</span>
                </div>
                <div className="summary-row">
                  <span>Biaya layanan</span>
                  <span>{formatIDR(cartEntries.length ? serviceFee : 0)}</span>
                </div>
                <div className="summary-row total">
                  <span>Total bayar</span>
                  <span>{formatIDR(cartEntries.length ? cartSubtotal + serviceFee : 0)}</span>
                </div>
              </div>
              <button
                className="btn btn-accent btn-block"
                style={{ marginTop: 18 }}
                type="submit"
                disabled={submitting || !cartEntries.length}
              >
                {submitting ? "Memproses..." : "Bayar sekarang"}
              </button>
              <p className="small muted" style={{ marginTop: 12 }}>
                Simpan kode pesananmu: pesanan yang belum dibayar bisa dilacak dan dibayar lagi lewat Cek Pesanan.
              </p>
            </div>
          </aside>
        </div>
      </form>
    </div>
  );
}
