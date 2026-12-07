import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { CaptchaField } from "../components/CaptchaField";
import { OrderCard } from "../components/OrderCard";
import { useApp } from "../context/AppContext";
import { apiRequest, sha256, validateEmail, validateWhatsApp } from "../lib/api";

export function LoginPage() {
  const { setSession, toast } = useApp();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [captcha, setCaptcha] = useState({ captchaId: "", question: "" });
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [loading, setLoading] = useState(false);

  const loadCaptcha = () => {
    apiRequest("/api/captcha")
      .then((res) => {
        setCaptcha({ captchaId: res.captchaId || "", question: res.question || "" });
        setCaptchaAnswer("");
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadCaptcha();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateEmail(email)) return toast("Periksa lagi alamat emailnya.", "error");
    if (!password) return toast("Kata sandi belum diisi.", "error");
    if (!captchaAnswer.trim() && !turnstileToken) return toast("Selesaikan verifikasi keamanan dulu.", "error");
    setLoading(true);
    try {
      const res = await apiRequest("/api/login", {
        method: "POST",
        body: {
          email: email.trim().toLowerCase(),
          passwordHash: await sha256(password),
          captchaId: captcha.captchaId,
          captchaAnswer: captchaAnswer.trim(),
          turnstileToken,
        },
      });
      setSession("site", { token: res.token, user: res.user });
      toast(`Selamat datang kembali, ${res.user.name.split(" ")[0]}.`);
      navigate("/orders");
    } catch (err) {
      toast(err.message, "error");
      loadCaptcha();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="container" style={{ maxWidth: 480 }}>
      <div className="card auth-card">
        <h1>Masuk</h1>
        <p className="muted">Masuk untuk melihat pesanan dan poin loyalty kamu.</p>
        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="login-email">Email</label>
            <input id="login-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="login-pass">Kata sandi</label>
            <input id="login-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <CaptchaField
            captcha={captcha}
            captchaAnswer={captchaAnswer}
            onAnswerChange={setCaptchaAnswer}
            onRefresh={loadCaptcha}
            onTurnstileToken={setTurnstileToken}
          />
          <button className="btn btn-primary btn-block" type="submit" disabled={loading}>
            {loading ? "Masuk..." : "Masuk"}
          </button>
        </form>
        <p className="small muted" style={{ marginTop: 14 }}>
          <Link to="/forgot-password">Lupa kata sandi?</Link> | Belum punya akun? <Link to="/register">Daftar</Link>
        </p>
      </div>
    </div>
  );
}

export function RegisterPage() {
  const { setSession, toast } = useApp();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [wa, setWa] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [step, setStep] = useState("form"); // form | otp
  const [otp, setOtp] = useState("");
  const [devHint, setDevHint] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (name.trim().length < 2) return toast("Nama lengkap perlu diisi.", "error");
    if (!validateEmail(email)) return toast("Periksa lagi alamat emailnya.", "error");
    if (!validateWhatsApp(wa)) return toast("Nomor WhatsApp perlu diawali 08 dan berisi nomor yang benar.", "error");
    if (password.length < 8) return toast("Kata sandi minimal 8 karakter.", "error");
    if (password !== confirm) return toast("Pengulangan kata sandi belum sama.", "error");
    setLoading(true);
    try {
      const res = await apiRequest("/api/register", {
        method: "POST",
        body: { name: name.trim(), email: email.trim().toLowerCase(), whatsapp: wa.trim(), passwordHash: await sha256(password) },
      });
      setDevHint(res.devOtp ? `Kode OTP (simulasi): ${res.devOtp}` : "");
      setStep("otp");
      toast(res.message || "Kode OTP verifikasi dikirim ke email kamu.");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOTP = async (e) => {
    e.preventDefault();
    if (!otp.trim()) return toast("Masukkan kode OTP 6 digit.", "error");
    setLoading(true);
    try {
      const res = await apiRequest("/api/register/verify-otp", {
        method: "POST",
        body: { email: email.trim().toLowerCase(), otp: otp.trim() },
      });
      setSession("site", { token: res.token, user: res.user });
      toast("Email terverifikasi! Akun berhasil dibuat.");
      navigate("/orders");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="container" style={{ maxWidth: 480 }}>
      <div className="card auth-card">
        <h1>{step === "form" ? "Daftar" : "Verifikasi Email"}</h1>
        {step === "form" ? (
          <form onSubmit={handleSubmit}>
            <div className="field"><label>Nama lengkap</label><input value={name} onChange={(e) => setName(e.target.value)} required /></div>
            <div className="field"><label>Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
            <div className="field"><label>Nomor WhatsApp</label><input type="tel" value={wa} onChange={(e) => setWa(e.target.value)} required /></div>
            <div className="field"><label>Kata sandi</label><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
            <div className="field"><label>Ulangi kata sandi</label><input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /></div>
            <button className="btn btn-primary btn-block" type="submit" disabled={loading}>
              {loading ? "Mengirim OTP..." : "Daftar"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOTP}>
            <p className="muted">Masukkan 6 digit kode OTP yang dikirim ke <strong>{email.trim().toLowerCase()}</strong>.</p>
            <div className="field">
              <label>Kode OTP</label>
              <input type="text" inputMode="numeric" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value)} required />
              {devHint && <span className="hint">{devHint}</span>}
            </div>
            <button className="btn btn-primary btn-block" type="submit" disabled={loading}>
              {loading ? "Memverifikasi..." : "Verifikasi & Selesaikan Daftar"}
            </button>
            <button className="btn btn-ghost btn-block" type="button" style={{ marginTop: 8 }} onClick={() => setStep("form")}>
              Kembali ubah data
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export function ProfilePage() {
  const { siteUser, setSession } = useApp();
  const [points, setPoints] = useState(siteUser?.points ?? 0);

  useEffect(() => {
    if (!siteUser) return;
    apiRequest("/api/me")
      .then((res) => {
        if (res.user) {
          setPoints(res.user.points ?? 0);
          const stored = JSON.parse(localStorage.getItem("tmii-session-v2") || "{}");
          if (stored?.token) setSession("site", { ...stored, user: res.user });
        }
      })
      .catch(() => {});
  }, [siteUser?.email]);

  if (!siteUser) {
    return (
      <div className="container">
        <div className="card empty-state">
          <h3>Belum masuk</h3>
          <Link className="btn btn-primary" to="/login">Masuk</Link>
        </div>
      </div>
    );
  }
  return (
    <div className="container">
      <div className="page-head">
        <h1>Profil saya</h1>
        <p className="muted">Kelola informasi akun dan tukarkan poin loyalty kamu.</p>
      </div>
      <div className="two-column">
        <div className="card card-pad" style={{ display: "grid", gap: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, paddingBottom: 18, borderBottom: "1px solid var(--line)" }}>
            <div
              style={{
                width: 60,
                height: 60,
                borderRadius: "50%",
                background: "var(--green-900)",
                color: "#fff",
                display: "grid",
                placeItems: "center",
                fontSize: 24,
                fontWeight: 800,
                flexShrink: 0,
              }}
            >
              {(siteUser.name || "?").trim().charAt(0).toUpperCase()}
            </div>
            <div>
              <h2 style={{ margin: "0 0 4px" }}>{siteUser.name}</h2>
              <span className="status-tag status-paid">Akun Terverifikasi</span>
            </div>
          </div>

          <div style={{ display: "grid", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, paddingBottom: 10, borderBottom: "1px solid var(--line)", flexWrap: "wrap" }}>
              <span className="muted">Nama lengkap</span>
              <strong>{siteUser.name}</strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, paddingBottom: 10, borderBottom: "1px solid var(--line)", flexWrap: "wrap" }}>
              <span className="muted">Email</span>
              <strong>{siteUser.email}</strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <span className="muted">Nomor WhatsApp</span>
              <strong>{siteUser.whatsapp}</strong>
            </div>
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", paddingTop: 4 }}>
            <Link className="btn btn-primary" to="/orders">Lihat Pesanan Saya</Link>
          </div>
        </div>

        <div
          className="card card-pad"
          style={{
            background: "linear-gradient(135deg, var(--green-950), var(--green-700))",
            color: "#fff",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            gap: 16,
          }}
        >
          <div>
            <span className="small" style={{ opacity: 0.85, textTransform: "uppercase", letterSpacing: 1 }}>
              TMII Loyalty Member
            </span>
            <h2 style={{ margin: "8px 0", fontSize: 38, color: "#fff" }}>{points} Poin</h2>
            <p className="small" style={{ opacity: 0.9, lineHeight: 1.6 }}>
              Dapatkan 1 poin setiap transaksi lunas Rp 10.000. Pembelian sebelumnya tanpa login dengan email yang sama otomatis tercatat ke akunmu.
            </p>
          </div>
          <Link className="btn btn-accent" to="/loyalty">
            Tukar Poin Loyalty
          </Link>
        </div>
      </div>
    </div>
  );
}

export function OrdersPage() {
  const { config, siteUser } = useApp();
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!config.accountsEnabled) {
      navigate("/check-order", { replace: true });
      return;
    }
    if (!siteUser) {
      navigate("/login", { replace: true });
      return;
    }
    apiRequest("/api/orders")
      .then((res) => setOrders(res.orders || []))
      .finally(() => setLoading(false));
  }, [config.accountsEnabled, navigate, siteUser]);

  const filtered =
    filter === "unpaid"
      ? orders.filter((o) => o.status === "unpaid")
      : filter === "done"
        ? orders.filter((o) => o.status === "paid")
        : orders;

  return (
    <div className="container">
      <div className="page-head">
        <h1>Pesanan saya</h1>
      </div>
      <div className="tabs">
        <button type="button" aria-selected={filter === "all"} onClick={() => setFilter("all")}>Semua</button>
        <button type="button" aria-selected={filter === "unpaid"} onClick={() => setFilter("unpaid")}>Belum selesai</button>
        <button type="button" aria-selected={filter === "done"} onClick={() => setFilter("done")}>Selesai</button>
      </div>
      {loading ? (
        <div className="card card-pad"><p className="muted">Memuat pesanan...</p></div>
      ) : filtered.length ? (
        filtered.map((o) => (
          <OrderCard
            key={o.code}
            order={o}
            onOrderUpdated={(updated) => setOrders((prev) => prev.map((x) => (x.code === updated.code ? updated : x)))}
          />
        ))
      ) : (
        <div className="card empty-state">
          <h3>Belum ada pesanan</h3>
          <Link className="btn btn-accent" to="/tickets">Pesan tiket</Link>
        </div>
      )}
    </div>
  );
}

export function ForgotPasswordPage() {
  const { toast } = useApp();
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState("");
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validateEmail(email)) return toast("Periksa lagi alamat emailnya.", "error");
    try {
      const res = await apiRequest("/api/password/forgot", { method: "POST", body: { email } });
      setMsg(res.message || "Jika email terdaftar, tautan reset telah dikirim.");
    } catch (err) {
      toast(err.message, "error");
    }
  };
  return (
    <div className="container" style={{ maxWidth: 480 }}>
      <div className="card auth-card">
        <h1>Lupa kata sandi</h1>
        {msg ? <div className="alert alert-info">{msg}</div> : null}
        <form onSubmit={handleSubmit}>
          <div className="field"><label>Email terdaftar</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
          <button className="btn btn-primary btn-block" type="submit">Kirim tautan reset</button>
        </form>
      </div>
    </div>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const { toast } = useApp();
  const [pass, setPass] = useState("");
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (pass.length < 8) return toast("Kata sandi minimal 8 karakter.", "error");
    if (pass !== confirm) return toast("Pengulangan kata sandi belum sama.", "error");
    try {
      await apiRequest("/api/password/reset", { method: "POST", body: { token, passwordHash: await sha256(pass) } });
      setDone(true);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  return (
    <div className="container" style={{ maxWidth: 480 }}>
      <div className="card auth-card">
        <h1>Reset kata sandi</h1>
        {!token ? (
          <div className="alert alert-error">Tautan reset ini tidak lengkap.</div>
        ) : done ? (
          <div className="alert alert-info">Kata sandi berhasil diganti. Silakan masuk kembali.</div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="field"><label>Kata sandi baru</label><input type="password" value={pass} onChange={(e) => setPass(e.target.value)} required /></div>
            <div className="field"><label>Ulangi kata sandi baru</label><input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /></div>
            <button className="btn btn-primary btn-block" type="submit">Simpan kata sandi</button>
          </form>
        )}
      </div>
    </div>
  );
}

export function ChangePasswordPage() {
  const { adminUser, setSession, toast } = useApp();
  const navigate = useNavigate();
  const [pass, setPass] = useState("");
  const [confirm, setConfirm] = useState("");

  useEffect(() => {
    if (!adminUser) navigate("/admin-login", { replace: true });
  }, [adminUser, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (pass.length < 6) return toast("Kata sandi minimal 6 karakter.", "error");
    if (pass !== confirm) return toast("Pengulangan kata sandi belum sama.", "error");
    try {
      await apiRequest("/api/password/change", {
        method: "POST",
        body: { passwordHash: await sha256(pass) },
        area: "admin",
      });
      const updated = { ...adminUser, mustChangePassword: false };
      const stored = JSON.parse(localStorage.getItem("tmii-admin-session-v1") || "{}");
      setSession("admin", { ...stored, user: updated });
      toast("Kata sandi baru tersimpan.");
      navigate(updated.role === "superadmin" ? "/admin" : updated.permissions?.includes("dashboard") ? "/panel" : "/scan", { replace: true });
    } catch (err) {
      toast(err.message, "error");
    }
  };

  return (
    <div className="container" style={{ maxWidth: 480 }}>
      <div className="card auth-card">
        <h1>Buat kata sandi pribadi</h1>
        <p className="muted">Sandi akunmu baru direset. Buat sandi pribadi sebelum melanjutkan.</p>
        <form onSubmit={handleSubmit}>
          <div className="field"><label>Kata sandi baru</label><input type="password" value={pass} onChange={(e) => setPass(e.target.value)} required /></div>
          <div className="field"><label>Ulangi kata sandi</label><input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /></div>
          <button className="btn btn-primary btn-block" type="submit">Simpan kata sandi</button>
        </form>
      </div>
    </div>
  );
}
