import { useEffect, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { guestContact, useApp } from "../context/AppContext";
import { apiRequest, formatIDR } from "../lib/api";

export function Layout({ children }) {
  const { config, catalog, cartCount, siteUser, logout, toasts, paymentModalOrder, setPaymentModalOrder, getOrderTotal, toast } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [paying, setPaying] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setProfileOpen(false);
        setPaymentModalOrder(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setPaymentModalOrder]);

  const handleConfirmDemoPayment = async () => {
    if (!paymentModalOrder?.order) return;
    setPaying(true);
    try {
      const code = paymentModalOrder.order.code;
      await apiRequest(`/api/orders/${code}/pay`, {
        method: "POST",
        body: { contact: guestContact() },
      });
      try {
        sessionStorage.setItem("tmii-just-paid", code);
      } catch {
        // ignore
      }
      const nav = paymentModalOrder.onSuccessNavigate;
      setPaymentModalOrder(null);
      if (nav) nav(`/payment-success?kode=${code}`);
      else navigate(`/payment-success?kode=${code}`);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setPaying(false);
    }
  };

  const navLinkClass = ({ isActive }) => (isActive ? "active" : undefined);

  return (
    <>
      <a className="skip-link" href="#main">
        Lewati ke isi halaman
      </a>

      <header id="site-header" className="site-header">
        <div className="header-inner">
          <Link className="brand" to="/">
            TMII Tiket
          </Link>

          <nav className="main-nav" aria-label="Navigasi utama">
            <NavLink to="/" end className={navLinkClass}>
              Beranda
            </NavLink>
            <NavLink to="/tickets" className={navLinkClass}>
              Tiket
            </NavLink>
            <NavLink to="/attractions" className={navLinkClass}>
              Wahana
            </NavLink>
            <NavLink to="/about" className={navLinkClass}>
              Tentang
            </NavLink>
            <Link to="/#fasilitas">Fasilitas</Link>
            <Link to="/#lokasi">Lokasi</Link>
            <Link to="/#kontak">Kontak</Link>
          </nav>

          <div className="header-actions">
            <Link className="header-link hide-mobile" to="/check-order">
              Cek Pesanan
            </Link>
            {config.accountsEnabled && (
              siteUser ? (
                <div className="profile-wrap">
                  <button
                    className="profile-button"
                    type="button"
                    aria-expanded={profileOpen}
                    onClick={() => setProfileOpen((v) => !v)}
                  >
                    <span className="avatar" aria-hidden="true">
                      {(siteUser.name || "?").trim().charAt(0).toUpperCase()}
                    </span>
                    <span>{siteUser.name.split(" ")[0]}</span>
                  </button>
                  {profileOpen && (
                    <div className="profile-menu">
                      <p>
                        <strong>{siteUser.name}</strong>
                        <br />
                        <span className="small muted">{siteUser.email}</span>
                      </p>
                      <Link to="/profile" onClick={() => setProfileOpen(false)}>
                        Profil saya
                      </Link>
                      <Link to="/loyalty" onClick={() => setProfileOpen(false)}>
                        Tukar Poin Loyalty
                      </Link>
                      <Link to="/orders" onClick={() => setProfileOpen(false)}>
                        Pesanan saya
                      </Link>
                      {siteUser.role === "superadmin" && (
                        <Link to="/admin" onClick={() => setProfileOpen(false)}>
                          Super Admin
                        </Link>
                      )}
                      <button
                        type="button"
                        className="logout"
                        onClick={async () => {
                          await logout("site");
                          setProfileOpen(false);
                          toast("Kamu sudah keluar.");
                        }}
                      >
                        Keluar
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <Link className="header-link" to="/login">
                  Masuk
                </Link>
              )
            )}
            <button
              className="btn btn-primary menu-button"
              type="button"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              Menu
            </button>
          </div>
        </div>

        <div className={`mobile-panel${menuOpen ? " is-open" : ""}`} hidden={!menuOpen}>
          <nav aria-label="Navigasi seluler">
            <Link to="/" onClick={() => setMenuOpen(false)}>Beranda</Link>
            <Link to="/tickets" onClick={() => setMenuOpen(false)}>Tiket</Link>
            <Link to="/attractions" onClick={() => setMenuOpen(false)}>Wahana</Link>
            <Link to="/about" onClick={() => setMenuOpen(false)}>Tentang</Link>
            <a href="/#fasilitas" onClick={() => setMenuOpen(false)}>Fasilitas</a>
            <a href="/#lokasi" onClick={() => setMenuOpen(false)}>Lokasi</a>
            <a href="/#kontak" onClick={() => setMenuOpen(false)}>Kontak</a>
            <Link to="/check-order" onClick={() => setMenuOpen(false)}>Cek Pesanan</Link>
            {cartCount > 0 && (
              <Link to="/booking" onClick={() => setMenuOpen(false)}>
                Keranjang ({cartCount})
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main id="main" className="app">
        {children}
      </main>

      <footer id="site-footer" className="site-footer">
        <div className="footer-inner">
          <strong>TMII Tiket. Mockup konsep, belum terbit.</strong>
          <p>
            Harga, tanggal, dan pesanan di situs ini adalah contoh untuk pengembangan. Foto kawasan berasal dari Wikimedia Commons, kredit lengkap ada di berkas assets/CREDITS.md.
          </p>
          <p>Kontak resmi dan jam operasional perlu diisi dari kanal resmi TMII sebelum versi ini diterbitkan.</p>
        </div>
      </footer>

      {paymentModalOrder && (
        <div
          className="dialog-backdrop"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgb(14 58 38 / 0.45)",
            display: "grid",
            placeItems: "center",
            zIndex: 90,
            padding: 20,
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setPaymentModalOrder(null);
          }}
        >
          <div className="dialog" open style={{ position: "static", margin: 0, background: "var(--white)", borderRadius: "var(--radius-md)", boxShadow: "var(--shadow-lg)" }}>
            <div className="dialog-inner">
              <h2>Selesaikan pembayaran</h2>
              <p className="muted">
                Kode pesanan <strong>{paymentModalOrder.order.code}</strong>
              </p>
              <div className="summary-list">
                <div className="summary-row">
                  <span>Metode</span>
                  <span>
                    {catalog.paymentMethods.find((m) => m.id === paymentModalOrder.order.paymentMethod)?.name ||
                      paymentModalOrder.order.paymentMethod}
                  </span>
                </div>
                <div className="summary-row total">
                  <span>Total bayar</span>
                  <span>{formatIDR(getOrderTotal(paymentModalOrder.order))}</span>
                </div>
              </div>
              <p className="small muted">
                Pembayaran simulasi (kunci Midtrans belum aktif di backend). Klik tombol di bawah untuk melunasi pesanan.
              </p>
              <div className="dialog-actions">
                <button className="btn btn-accent" type="button" disabled={paying} onClick={handleConfirmDemoPayment}>
                  {paying ? "Memproses..." : `Bayar ${formatIDR(getOrderTotal(paymentModalOrder.order))}`}
                </button>
                <button className="btn btn-outline" type="button" onClick={() => setPaymentModalOrder(null)}>
                  Nanti saja
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div id="toast-region" className="toast-region" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast${t.type === "error" ? " error" : ""}`}>
            {t.message}
          </div>
        ))}
      </div>
    </>
  );
}
