import { useState } from "react";
import { OrderCard } from "../components/OrderCard";
import { rememberGuestContact, useApp } from "../context/AppContext";
import { apiRequest, validateEmail } from "../lib/api";

export function LookupPage() {
  const { toast } = useApp();
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState("request"); // request | verify | done
  const [devHint, setDevHint] = useState("");
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(false);

  const handleRequestOTP = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!validateEmail(cleanEmail)) {
      toast("Masukkan alamat email yang benar.", "error");
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest("/api/orders/lookup/request-otp", {
        method: "POST",
        body: { email: cleanEmail },
      });
      setDevHint(res.devOtp ? `Kode OTP (simulasi): ${res.devOtp}` : "");
      setStep("verify");
      toast(res.message || "Kode OTP dikirim ke email kamu.");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOTP = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const cleanOTP = otp.trim();
    if (!cleanOTP) {
      toast("Masukkan kode OTP 6 digit dari email kamu.", "error");
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest("/api/orders/lookup/verify-otp", {
        method: "POST",
        body: { email: cleanEmail, otp: cleanOTP },
      });
      rememberGuestContact(cleanEmail);
      setOrders(res.orders || []);
      setStep("done");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="container">
      <div className="page-head">
        <h1>Cek Pesanan</h1>
        <p>Masukkan email yang dipakai saat memesan, lalu verifikasi dengan kode OTP yang dikirim ke emailmu.</p>
      </div>
      <div className="two-column">
        <div className="card card-pad">
          {step === "request" ? (
            <form onSubmit={handleRequestOTP} noValidate>
              <div className="field">
                <label htmlFor="lookup-email">Email pemesan</label>
                <input
                  id="lookup-email"
                  type="email"
                  placeholder="nama@email.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                />
              </div>
              <button className="btn btn-primary" type="submit" disabled={loading}>
                {loading ? "Mengirim OTP..." : "Kirim Kode OTP"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOTP} noValidate>
              <div className="field">
                <label htmlFor="lookup-otp">Kode OTP untuk {email.trim().toLowerCase()}</label>
                <input
                  id="lookup-otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="6 digit kode OTP"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  autoComplete="one-time-code"
                />
                {devHint && <span className="hint">{devHint}</span>}
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button className="btn btn-primary" type="submit" disabled={loading}>
                  {loading ? "Memverifikasi..." : "Verifikasi & Lihat Pesanan"}
                </button>
                <button
                  className="btn btn-ghost"
                  type="button"
                  onClick={() => {
                    setStep("request");
                    setOtp("");
                    setDevHint("");
                  }}
                >
                  Ganti email
                </button>
              </div>
            </form>
          )}
        </div>

        <section aria-live="polite">
          {step !== "done" ? (
            <div className="card empty-state">
              <h3>Menunggu verifikasi OTP</h3>
              <p>Setelah verifikasi email berhasil, seluruh pesananmu akan tampil di sini.</p>
            </div>
          ) : orders.length === 0 ? (
            <div className="card empty-state">
              <h3>Belum ada pesanan</h3>
              <p>Belum ada pesanan yang tercatat untuk email {email.trim().toLowerCase()}.</p>
            </div>
          ) : (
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
