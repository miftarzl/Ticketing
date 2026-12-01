import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { apiRequest, sha256, validateEmail } from "../lib/api";

function homeForAdminUser(user) {
  if (!user) return null;
  if (user.mustChangePassword) return "/ganti-sandi";
  if (user.role === "superadmin") return "/admin";
  if (user.permissions?.includes("dashboard")) return "/panel";
  if (user.permissions?.includes("scan")) return "/scan";
  return null;
}

export function AdminLoginPage() {
  const { adminUser, setSession, logout, toast } = useApp();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const dest = homeForAdminUser(adminUser);
    if (dest) navigate(dest, { replace: true });
  }, [adminUser, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!validateEmail(cleanEmail)) {
      toast("Periksa lagi alamat emailnya.", "error");
      return;
    }
    if (!password) {
      toast("Kata sandi belum diisi.", "error");
      return;
    }
    setLoading(true);
    try {
      const passwordHash = await sha256(password);
      const res = await apiRequest("/api/login", {
        method: "POST",
        body: { email: cleanEmail, passwordHash },
        area: "admin",
      });
      const dest = homeForAdminUser(res.user);
      if (!dest) {
        await logout("admin");
        toast("Akun ini bukan akun pengelola.", "error");
        return;
      }
      setSession("admin", { token: res.token, user: res.user });
      toast(`Selamat datang, ${res.user.name}.`);
      navigate(dest, { replace: true });
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="admin-login-wrap">
      <div className="card admin-login-card">
        <div className="brand" style={{ marginBottom: 16 }}>
          <span className="brand-mark" aria-hidden="true">
            TM
          </span>
          <span>TMII Pengelola</span>
        </div>
        <h1>Masuk Pengelola</h1>
        <p className="muted" style={{ marginBottom: 20 }}>
          Untuk Super Admin, Admin, dan Petugas Scanner gerbang.
        </p>

        <form onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="admin-email">Email pengelola</label>
            <input
              id="admin-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="superadmin.nurdin@tmii.id"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="admin-password">Kata sandi</label>
            <input
              id="admin-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <button className="btn btn-primary btn-block" type="submit" disabled={loading}>
            {loading ? "Memeriksa..." : "Masuk"}
          </button>
        </form>

        <p className="small muted" style={{ marginTop: 18, textAlign: "center" }}>
          <Link to="/">Kembali ke situs pengunjung</Link>
        </p>
      </div>
    </div>
  );
}
