import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Html5Qrcode } from "html5-qrcode";
import { useApp } from "../context/AppContext";
import { apiRequest } from "../lib/api";

export function ScanPage() {
  const { adminUser, hasPermission, logout, toast } = useApp();
  const navigate = useNavigate();

  const canScan = hasPermission("scan", "admin");
  const canSeeLogs = hasPermission("logs", "admin");

  const [deviceId, setDeviceId] = useState(
    () => localStorage.getItem("tmii-scanner-id") || adminUser?.name || "gerbang-1",
  );
  const [manualInput, setManualInput] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraStatus, setCameraStatus] = useState("Kamera belum aktif.");
  const [validating, setValidating] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [logs, setLogs] = useState([]);
  const [logSearch, setLogSearch] = useState("");
  const [logFilter, setLogFilter] = useState("");

  const qrInstanceRef = useRef(null);
  const busyScanRef = useRef(false);

  useEffect(() => {
    if (!adminUser) {
      navigate("/admin-login", { replace: true });
    }
  }, [adminUser, navigate]);

  const loadLogs = async () => {
    if (!canSeeLogs) return;
    try {
      const res = await apiRequest("/api/admin/scan-logs", { area: "admin" });
      setLogs(res.logs || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (canScan && canSeeLogs) loadLogs();
  }, [canScan, canSeeLogs]);

  useEffect(() => {
    return () => {
      if (qrInstanceRef.current) {
        qrInstanceRef.current.stop().catch(() => {});
        qrInstanceRef.current = null;
      }
    };
  }, []);

  if (!adminUser) return null;
  if (!canScan) {
    return (
      <div className="container" style={{ paddingTop: 72 }}>
        <div className="card empty-state" style={{ textAlign: "center" }}>
          <h1 style={{ fontSize: 52, marginBottom: 8 }}>404</h1>
          <h3>Halaman tidak ditemukan</h3>
          <p style={{ marginInline: "auto" }}>Alamat yang kamu buka tidak tersedia di situs ini.</p>
          <Link className="btn btn-primary" to="/">
            Kembali ke beranda
          </Link>
        </div>
      </div>
    );
  }

  const runValidation = async (rawValue) => {
    const clean = String(rawValue || "").trim();
    if (!clean) {
      toast("Isi token QR atau ID tiket dulu.", "error");
      return;
    }
    setValidating(true);
    try {
      const payload = clean.startsWith("T1.")
        ? { token: clean, scannerId: deviceId }
        : { ticketId: clean, scannerId: deviceId };
      const res = await apiRequest("/api/tickets/validate", {
        method: "POST",
        body: payload,
        area: "admin",
      });
      setScanResult(res);
      if (res.ok) toast("Tiket sah. Pengunjung boleh masuk.");
      else toast(res.message || "Tiket ditolak.", "error");
      await loadLogs();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setValidating(false);
    }
  };

  const startCamera = async () => {
    try {
      setCameraStatus("Membuka kamera...");
      const scanner = new Html5Qrcode("scanner-reader");
      qrInstanceRef.current = scanner;
      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        async (decodedText) => {
          if (busyScanRef.current) return;
          busyScanRef.current = true;
          setManualInput(decodedText);
          await runValidation(decodedText);
          setTimeout(() => {
            busyScanRef.current = false;
          }, 2200);
        },
        () => {},
      );
      setCameraOn(true);
      setCameraStatus("Kamera aktif. Arahkan ke QR e-tiket pengunjung.");
    } catch (err) {
      setCameraOn(false);
      setCameraStatus(`Kamera tidak bisa dibuka: ${err?.message || err}`);
      toast("Kamera tidak bisa dibuka. Gunakan unggah gambar atau ketik kode manual.", "error");
    }
  };

  const stopCamera = async () => {
    if (qrInstanceRef.current) {
      await qrInstanceRef.current.stop().catch(() => {});
      qrInstanceRef.current = null;
    }
    setCameraOn(false);
    setCameraStatus("Kamera mati.");
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const scanner = qrInstanceRef.current || new Html5Qrcode("scanner-reader-file");
      const decoded = await scanner.scanFile(file, false);
      setManualInput(decoded);
      await runValidation(decoded);
    } catch {
      toast("Tidak ada QR atau barcode yang terbaca di gambar itu.", "error");
    } finally {
      e.target.value = "";
    }
  };

  const filteredLogs = logs.filter((l) => {
    if (logFilter && l.result !== logFilter) return false;
    const q = logSearch.trim().toLowerCase();
    if (!q) return true;
    return [l.order_code, l.reason, l.scanner_id, l.officer_email, l.result]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });

  return (
    <div className="container" style={{ paddingTop: 28, paddingBottom: 56 }}>
      <div className="page-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
        <div>
          <h1>Pindai Tiket</h1>
          <p className="muted">
            Arahkan kamera ke QR e-tiket pengunjung, unggah gambar QR, atau masukkan kode pindai manual.
          </p>
        </div>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          {adminUser.role === "superadmin" || hasPermission("dashboard", "admin") ? (
            <Link className="btn btn-outline" to={adminUser.role === "superadmin" ? "/admin" : "/panel"}>
              Kembali ke panel admin
            </Link>
          ) : null}
          <button
            className="btn btn-ghost"
            type="button"
            onClick={async () => {
              await logout("admin");
              navigate("/admin-login", { replace: true });
            }}
          >
            Keluar ({adminUser.name})
          </button>
        </div>
      </div>

      <div className="two-column">
        <section className="card card-pad scanner-card">
          <h2>Pemindai Kamera & Manual</h2>
          <div className="field">
            <label htmlFor="scan-device">Nama gerbang / perangkat</label>
            <input
              id="scan-device"
              type="text"
              value={deviceId}
              onChange={(e) => {
                setDeviceId(e.target.value);
                localStorage.setItem("tmii-scanner-id", e.target.value);
              }}
            />
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
            {!cameraOn ? (
              <button className="btn btn-primary" type="button" onClick={startCamera}>
                Nyalakan kamera
              </button>
            ) : (
              <button className="btn btn-outline" type="button" onClick={stopCamera}>
                Matikan kamera
              </button>
            )}
            <label className="btn btn-outline" style={{ cursor: "pointer" }}>
              Pindai dari gambar
              <input type="file" accept="image/*" hidden onChange={handleImageUpload} />
            </label>
          </div>
          <p className="small muted">{cameraStatus}</p>

          <div id="scanner-reader" style={{ marginTop: 12, borderRadius: 12, overflow: "hidden" }} />
          <div id="scanner-reader-file" hidden />

          <form
            style={{ marginTop: 18 }}
            onSubmit={(e) => {
              e.preventDefault();
              runValidation(manualInput);
            }}
          >
            <div className="field">
              <label htmlFor="manual-token">Token QR atau Kode Pindai Cadangan</label>
              <input
                id="manual-token"
                type="text"
                placeholder="Tempel token T1... atau 12 digit kode pindai"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
              />
            </div>
            <button className="btn btn-accent" type="submit" disabled={validating}>
              {validating ? "Memvalidasi..." : "Validasi & Tukarkan Tiket"}
            </button>
          </form>
        </section>

        <section className="card card-pad">
          <h2>Hasil Validasi</h2>
          {!scanResult ? (
            <p className="muted">Belum ada tiket yang dipindai pada sesi ini.</p>
          ) : (
            <div>
              <div className={`alert ${scanResult.ok ? "alert-info" : "alert-error"}`}>
                <strong>{scanResult.message}</strong>
                {scanResult.ticket && (
                  <p style={{ margin: "6px 0 0" }}>
                    ID Tiket: {scanResult.ticket.id} | Pesanan: {scanResult.ticket.orderCode} | Status:{" "}
                    <strong>{scanResult.ticket.status}</strong>
                  </p>
                )}
              </div>
              <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: 8 }}>
                {(scanResult.checks || []).map((ch) => (
                  <li key={ch.key} style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                    <span>{ch.ok ? "✅" : "❌"}</span>
                    <div>
                      <strong>{ch.label}</strong>
                      {ch.detail && <div className="small muted">{ch.detail}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {canSeeLogs && (
        <section className="card card-pad" style={{ marginTop: 24 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
            <h2>Log Pemindaian Terbaru</h2>
            <div style={{ display: "flex", gap: 10 }}>
              <input
                type="search"
                placeholder="Cari kode, petugas..."
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                style={{ padding: "8px 12px", border: "1px solid var(--line)", borderRadius: 8 }}
              />
              <select
                value={logFilter}
                onChange={(e) => setLogFilter(e.target.value)}
                style={{ padding: "8px 12px", border: "1px solid var(--line)", borderRadius: 8 }}
              >
                <option value="">Semua hasil</option>
                <option value="success">Berhasil</option>
                <option value="rejected">Ditolak</option>
              </select>
            </div>
          </div>

          {!filteredLogs.length ? (
            <p className="muted">Belum ada log pemindaian yang cocok.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Waktu</th>
                    <th>Hasil</th>
                    <th>Pesanan</th>
                    <th>Alasan / keterangan</th>
                    <th>Perangkat</th>
                    <th>Petugas</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLogs.map((log) => (
                    <tr key={log.id || `${log.createdAt}-${log.orderCode}`}>
                      <td>{new Date(log.created_at || log.createdAt).toLocaleString("id-ID")}</td>
                      <td>{log.result === "success" ? "Berhasil" : "Ditolak"}</td>
                      <td>{log.order_code || log.orderCode || "-"}</td>
                      <td>{log.reason || "-"}</td>
                      <td>{log.scanner_id || log.scannerId || "-"}</td>
                      <td>{log.officer_email || log.officerEmail || "-"}</td>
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
