import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { apiRequest } from "../lib/api";

export function LoyaltyPage() {
  const { siteUser, setSession, toast } = useApp();
  const [rewards, setRewards] = useState([]);
  const [redemptions, setRedemptions] = useState([]);
  const [points, setPoints] = useState(siteUser?.points ?? 0);
  const [loading, setLoading] = useState(true);
  const [redeemingId, setRedeemingId] = useState("");

  const loadData = async () => {
    setLoading(true);
    try {
      const rewRes = await apiRequest("/api/loyalty/rewards");
      setRewards(rewRes.rewards || []);
      if (siteUser) {
        const redRes = await apiRequest("/api/loyalty/redemptions");
        setRedemptions(redRes.redemptions || []);
        setPoints(redRes.points ?? 0);
      }
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [siteUser?.email]);

  const handleRedeem = async (reward) => {
    if (!siteUser) {
      toast("Masuk dulu untuk menukar poin loyalty.", "error");
      return;
    }
    setRedeemingId(reward.id);
    try {
      const res = await apiRequest("/api/loyalty/redeem", {
        method: "POST",
        body: { rewardId: reward.id },
      });
      setPoints(res.points ?? 0);
      const stored = JSON.parse(localStorage.getItem("tmii-session-v2") || "{}");
      if (stored?.token) setSession("site", { ...stored, user: { ...stored.user, points: res.points } });
      toast(`Berhasil! Kode voucher: ${res.redemption?.voucherCode}`);
      loadData();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setRedeemingId("");
    }
  };

  return (
    <div className="container">
      <div className="page-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1>Tukar Poin Loyalty</h1>
          <p>Tukarkan poin dari pembelian tiketmu dengan voucher menarik di kawasan TMII.</p>
        </div>
        {siteUser ? (
          <Link className="btn btn-outline" to="/profile">
            Kembali ke Profil
          </Link>
        ) : (
          <Link className="btn btn-primary" to="/login">
            Masuk untuk Tukar Poin
          </Link>
        )}
      </div>

      {siteUser && (
        <div
          className="card card-pad"
          style={{
            marginBottom: 24,
            background: "linear-gradient(135deg, var(--green-950), var(--green-700))",
            color: "#fff",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 16,
          }}
        >
          <div>
            <span className="small" style={{ opacity: 0.85, textTransform: "uppercase", letterSpacing: 1 }}>
              Saldo Poin Loyalty
            </span>
            <h2 style={{ margin: "4px 0 0", fontSize: 34, color: "#fff" }}>{points} Poin</h2>
          </div>
          <p className="small" style={{ maxWidth: 380, margin: 0, opacity: 0.9 }}>
            Setiap transaksi lunas Rp 10.000 otomatis menambah 1 poin ke akunmu.
          </p>
        </div>
      )}

      {loading ? (
        <div className="card card-pad"><p className="muted">Memuat daftar hadiah...</p></div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 18, marginBottom: 32 }}>
          {rewards.map((rw) => {
            const enough = siteUser && points >= rw.pointsCost;
            return (
              <article key={rw.id} className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <span className="cat-chip" style={{ alignSelf: "flex-start", background: "var(--kunyit-tint)", color: "var(--kunyit-text)" }}>
                  {rw.pointsCost} Poin
                </span>
                <h3 style={{ margin: 0 }}>{rw.title}</h3>
                <p className="muted" style={{ margin: 0, flex: 1 }}>{rw.description}</p>
                <button
                  className={`btn ${enough ? "btn-accent" : "btn-outline"}`}
                  type="button"
                  disabled={!siteUser || !enough || redeemingId === rw.id}
                  onClick={() => handleRedeem(rw)}
                >
                  {redeemingId === rw.id
                    ? "Memproses..."
                    : !siteUser
                      ? "Masuk untuk Tukar"
                      : enough
                        ? "Tukar Poin"
                        : `Butuh ${rw.pointsCost - points} poin lagi`}
                </button>
              </article>
            );
          })}
        </div>
      )}

      {siteUser && (
        <section className="card card-pad">
          <h2 style={{ marginBottom: 14 }}>Voucher & Riwayat Penukaran Saya</h2>
          {!redemptions.length ? (
            <p className="muted">Belum ada poin yang ditukarkan.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Kode Voucher</th><th>Hadiah</th><th>Poin</th><th>Tanggal Tukar</th></tr>
                </thead>
                <tbody>
                  {redemptions.map((r) => (
                    <tr key={r.id || r.voucherCode}>
                      <td><strong>{r.voucherCode}</strong></td>
                      <td>{r.rewardTitle}</td>
                      <td>-{r.pointsCost} poin</td>
                      <td>{new Date(r.createdAt).toLocaleString("id-ID")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
