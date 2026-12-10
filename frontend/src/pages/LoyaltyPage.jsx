import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { apiRequest } from "../lib/api";

function createIdempotencyKey() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function LoyaltyPage() {
  const { siteUser, setSession, toast } = useApp();
  const [tab, setTab] = useState("rewards"); // rewards | history
  const [rewards, setRewards] = useState([]);
  const [redemptions, setRedemptions] = useState([]);
  const [points, setPoints] = useState(siteUser?.points ?? 0);
  const [voucherPoints, setVoucherPoints] = useState(50);
  const [transferPoints, setTransferPoints] = useState(1);
  const [expiresInHours, setExpiresInHours] = useState(24);
  const [partnerAvailability, setPartnerAvailability] = useState({ vouchersEnabled: false, transfersEnabled: false, pointsToRupiahRate: 100 });
  const [loading, setLoading] = useState(true);
  const [redeemingId, setRedeemingId] = useState("");

  const assetSrc = (img) => (img ? (img.startsWith("/") ? img : `/${img}`) : "/assets/danau-archipelago.jpg");

  const loadData = async () => {
    setLoading(true);
    try {
      const rewRes = await apiRequest("/api/loyalty/rewards");
      setRewards(rewRes.rewards || []);
      const partnerRes = await apiRequest("/api/loyalty/partner");
      setPartnerAvailability(partnerRes);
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
      setTab("history");
      loadData();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setRedeemingId("");
    }
  };

  const handlePartnerRedeem = async (event, mode, retry = null) => {
    event?.preventDefault();
    if (!siteUser) {
      toast("Masuk dulu untuk menukar poin loyalty.", "error");
      return;
    }
    const idempotencyKey = retry?.idempotencyKey || createIdempotencyKey();
    const requestedPoints = Number(retry?.pointsCost ?? (mode === "voucher" ? voucherPoints : transferPoints));
    setRedeemingId(retry?.id || mode);
    try {
      const res = await apiRequest(`/api/loyalty/partner/${mode === "voucher" ? "vouchers" : "transfers"}`, {
        method: "POST",
        body: {
          points: requestedPoints,
          expiresInHours: Number(retry?.expiresInHours ?? expiresInHours),
          idempotencyKey,
        },
      });
      setPoints(res.points ?? 0);
      const stored = JSON.parse(localStorage.getItem("tmii-session-v2") || "{}");
      if (stored?.token) setSession("site", { ...stored, user: { ...stored.user, points: res.points } });
      if (mode === "voucher") {
        toast(res.redemption?.voucherCode
          ? `Voucher ${res.redemption.voucherCode} berhasil dibuat dan dikirim ke email.`
          : "Voucher berhasil dibuat dan dikirim ke email.");
      } else {
        toast("Transfer poin ke Nayaka Wallet berhasil.");
      }
      await loadData();
    } catch (err) {
      toast(err.message, "error");
      await loadData();
    } finally {
      setRedeemingId("");
    }
  };

  return (
    <div className="container">
      <div className="page-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1>Tukar Poin Loyalty</h1>
          <p>Tukarkan poin dari pembelian tiketmu dengan voucher, merchandise, atau tiket gratis.</p>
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
            marginBottom: 20,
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
            Pembelian tiket lunas tetap menghasilkan poin seperti sebelumnya. Untuk penukaran, 1 poin bernilai Rp 100.
          </p>
        </div>
      )}

      {siteUser && (
        <div className="tabs" role="tablist" aria-label="Menu loyalty">
          <button type="button" aria-selected={tab === "rewards"} onClick={() => setTab("rewards")}>
            Katalog Hadiah
          </button>
          <button type="button" aria-selected={tab === "history"} onClick={() => setTab("history")}>
            Riwayat & Voucher Saya ({redemptions.length})
          </button>
        </div>
      )}

      {tab === "rewards" && siteUser && (
        <section className="card card-pad" style={{ marginBottom: 20 }}>
          <h2 style={{ marginTop: 0 }}>Transfer poin ke Nayaka Wallet</h2>
          <p className="muted">Kirim poin langsung ke wallet dengan kurs 1 poin = Rp {partnerAvailability.pointsToRupiahRate || 100}.</p>
          {!partnerAvailability.transfersEnabled ? (
            <p className="small muted">Layanan ini belum tersedia. Silakan hubungi admin.</p>
          ) : (
            <form onSubmit={(event) => handlePartnerRedeem(event, "transfer")} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", alignItems: "end", gap: 12 }}>
              <div className="field">
                <label htmlFor="partner-points">Poin yang ditukar</label>
                <input id="partner-points" type="number" min="1" max={points} value={transferPoints} onChange={(e) => setTransferPoints(Number(e.target.value))} required />
              </div>
              <div>
                <p className="small muted" style={{ margin: "0 0 8px" }}>Transfer ke {siteUser.email}.</p>
                <button className="btn btn-accent" type="submit" disabled={redeemingId !== "" || transferPoints <= 0 || transferPoints > points}>
                  {redeemingId === "transfer" ? "Memproses..." : "Transfer Poin"}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {tab === "rewards" ? (
        loading ? (
          <div className="card card-pad"><p className="muted">Memuat daftar hadiah...</p></div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 18 }}>
            <article className="card" style={{ overflow: "hidden", display: "flex", flexDirection: "column" }}>
              <img
                src="/assets/coin-convert-uang-transparent.png"
                alt="Ilustrasi konversi poin menjadi uang"
                style={{ width: "100%", height: 150, objectFit: "contain", display: "block", padding: "8px 12px 0" }}
                loading="lazy"
              />
              <div className="card-pad" style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1 }}>
                <span className="cat-chip" style={{ alignSelf: "flex-start", background: "var(--kunyit-tint)", color: "var(--kunyit-text)" }}>
                  Minimal 50 Poin
                </span>
                <h3 style={{ margin: 0 }}>Voucher Partner</h3>
                <p className="muted" style={{ margin: 0, flex: 1 }}>
                  Tukarkan poin menjadi voucher dan kirim otomatis ke email akunmu. Nilai 1 poin = Rp {partnerAvailability.pointsToRupiahRate || 100}.
                </p>
                {!partnerAvailability.vouchersEnabled ? (
                  <p className="small muted">Layanan voucher belum tersedia. Silakan hubungi admin.</p>
                ) : !siteUser ? (
                  <Link className="btn btn-outline" to="/login">Masuk untuk Tukar</Link>
                ) : (
                  <form onSubmit={(event) => handlePartnerRedeem(event, "voucher")} style={{ display: "grid", gap: 10 }}>
                    <div className="field">
                      <label htmlFor="voucher-points">Poin yang ditukar</label>
                      <input id="voucher-points" type="number" min="50" max={points} value={voucherPoints} onChange={(e) => setVoucherPoints(Number(e.target.value))} required />
                    </div>
                    <div className="field">
                      <label htmlFor="voucher-expiry">Masa berlaku (jam)</label>
                      <input id="voucher-expiry" type="number" min="1" max="720" value={expiresInHours} onChange={(e) => setExpiresInHours(Number(e.target.value))} required />
                    </div>
                    <p className="small muted" style={{ margin: 0 }}>
                      Nilai voucher Rp {(Math.max(0, voucherPoints) * (partnerAvailability.pointsToRupiahRate || 100)).toLocaleString("id-ID")}.
                    </p>
                    <button
                      className="btn btn-accent"
                      type="submit"
                      disabled={redeemingId !== "" || voucherPoints < 50 || voucherPoints > points}
                    >
                      {redeemingId === "voucher"
                        ? "Memproses..."
                        : points < 50
                          ? "Butuh minimal 50 poin"
                          : voucherPoints > points
                            ? "Poin tidak cukup"
                            : "Tukar Voucher"}
                    </button>
                  </form>
                )}
              </div>
            </article>
            {rewards.map((rw) => {
              const enough = siteUser && points >= rw.pointsCost;
              return (
                <article key={rw.id} className="card" style={{ overflow: "hidden", display: "flex", flexDirection: "column" }}>
                  <img
                    src={assetSrc(rw.image)}
                    alt={rw.title}
                    style={{ width: "100%", height: 150, objectFit: "cover", display: "block" }}
                    loading="lazy"
                  />
                  <div className="card-pad" style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1 }}>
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
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : (
        <section className="card card-pad">
          <h2 style={{ marginBottom: 14 }}>Voucher & Riwayat Penukaran Saya</h2>
          {!redemptions.length ? (
            <div className="empty-state" style={{ padding: "24px 0" }}>
              <p className="muted">Belum ada poin yang ditukarkan.</p>
              <button className="btn btn-primary" type="button" onClick={() => setTab("rewards")}>
                Lihat Katalog Hadiah
              </button>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                    <tr><th>Kode / Transaksi</th><th>Penukaran</th><th>Poin</th><th>Status</th><th>Tanggal Tukar</th><th>Aksi</th></tr>
                </thead>
                <tbody>
                  {redemptions.map((r) => (
                    <tr key={r.id || r.voucherCode}>
                      <td><strong>{r.voucherCode || r.partnerTxID || "-"}</strong></td>
                      <td>{r.redemptionType === "voucher" ? "Voucher partner" : r.redemptionType === "transfer" ? "Transfer Nayaka Wallet" : r.rewardTitle}</td>
                      <td>-{r.pointsCost} poin</td>
                      <td>{r.status === "pending" ? "Menunggu konfirmasi" : r.status === "failed" ? "Gagal" : "Berhasil"}</td>
                      <td>{new Date(r.createdAt).toLocaleString("id-ID")}</td>
                      <td>
                        {r.status === "pending" && r.idempotencyKey && (
                          <button
                            className="btn btn-outline"
                            type="button"
                            disabled={redeemingId !== ""}
                            onClick={(event) => handlePartnerRedeem(event, r.redemptionType, r)}
                          >
                            {redeemingId === r.id ? "Mencoba..." : "Coba Lagi"}
                          </button>
                        )}
                      </td>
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
