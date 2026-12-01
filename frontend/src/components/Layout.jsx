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
      if (nav) nav(`/pembayaran-berhasil?kode=${code}`);
      else navigate(`/pembayaran-berhasil?kode=${code}`);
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
          <Link className="brand" to="/" aria-label="TMII Tiket, ke beranda">
            <span className="brand-mark" aria-hidden="true">
              TM
            </span>
            <span>TMII Tiket</span>
          </Link>

          <nav className="nav" aria-label="Navigasi utama">
            <NavLink to="/" end className={navLinkClass}>
              Beranda
            </NavLink>
            <NavLink to="/tiket" className={navLinkClass}>
              Tiket
            </NavLink>
            <NavLink to="/wahana" className={navLinkClass}>
              Wahana
            </NavLink>
            <NavLink to="/tentang" className={navLinkClass}>
              Tentang
            </NavLink>
            <NavLink to="/cek-pesanan" className={navLinkClass}>
              Cek Pesanan
            </NavLink>
          </nav>

          <div className="header-actions">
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
                      <Link to="/profil" onClick={() => setProfileOpen(false)}>
                        Profil saya
                      </Link>
                      <Link to="/pesanan" onClick={() => setProfileOpen(false)}>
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
                <>
                  <Link className="btn btn-ghost hide-mobile" to="/masuk">
                    Masuk
                  </Link>
                  <Link className="btn btn-primary hide-mobile" to="/daftar">
                    Daftar
                  </Link>
                </>
              )
            )}
            <Link className="cart-pill" to="/pemesanan" aria-label={`Lihat pemesanan, ${cartCount} tiket dipilih`}>
              <span>Pesanan</span>
              {cartCount > 0 && <span className="cart-badge">{cartCount}</span>}
            </Link>
            <button
              className="menu-toggle"
              type="button"
              aria-expanded={menuOpen}
              aria-label="Buka menu"
              onClick={() => setMenuOpen((v) => !v)}
            >
              &#9776;
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className="mobile-drawer" id="mobile-drawer">
            <Link to="/" onClick={() => setMenuOpen(false)}>
              Beranda
            </Link>
            <Link to="/tiket" onClick={() => setMenuOpen(false)}>
              Tiket
            </Link>
            <Link to="/wahana" onClick={() => setMenuOpen(false)}>
              Wahana
            </Link>
            <Link to="/tentang" onClick={() => setMenuOpen(false)}>
              Tentang
            </Link>
            <Link to="/cek-pesanan" onClick={() => setMenuOpen(false)}>
              Cek Pesanan
            </Link>
            <Link to="/pemesanan" onClick={() => setMenuOpen(false)}>
              Keranjang ({cartCount})
            </Link>
          </div>
        )}
      </header>

      <main id="main" className="app">
        {children}
      </main>

      <footer id="site-footer" className="site-footer">
        <div className="footer-inner">
          <div>
            <strong>TMII Tiket</strong>
            <p className="footer-note">
              Situs pemesanan tiket Taman Mini Indonesia Indah. Pesan dari rumah, bayar, lalu scan QR di gerbang.
            </p>
          </div>
          <div className="footer-links">
            <Link to="/tiket">Tiket</Link>
            <Link to="/wahana">Wahana</Link>
            <Link to="/tentang">Tentang</Link>
            <Link to="/cek-pesanan">Cek Pesanan</Link>
            <Link to="/admin-login">Portal Pengelola</Link>
          </div>
        </div>
        <div className="footer-bottom">
          <p>Harga, tanggal, dan pesanan contoh di situs ini digunakan untuk pengembangan. Kredit foto ada di assets/CREDITS.md.</p>
          <p>Backend: Go (Gin) + Cloud Firestore | Frontend: React + Vite</p>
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
          <div className="dialog" open style={{ position: "static", margin: 0 }}>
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
