import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Html5Qrcode } from "html5-qrcode";
import { useApp } from "../context/AppContext";
import { apiRequest, todayJakarta } from "../lib/api";
import {
  createOfflineScanId,
  findOfflineTicket,
  getOfflineScanStorageKey,
  loadOfflineScanState,
  saveOfflineScanState,
} from "../lib/offlineScan";

export function ScanPage() {
  const { adminUser, hasPermission, logout, toast } = useApp();
  const navigate = useNavigate();

  const canScan = hasPermission("scan", "admin");
  const canSeeLogs = hasPermission("logs", "admin");
  const offlineStorageKey = getOfflineScanStorageKey(adminUser?.email);

  const [deviceId, setDeviceId] = useState(
    () => localStorage.getItem("tmii-scanner-id") || adminUser?.name || "gerbang-1",
  );
  const [zone, setZone] = useState(
    () => adminUser?.allowedZone || localStorage.getItem("tmii-scanner-zone") || "tiket-masuk",
  );
  const [manualInput, setManualInput] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraStatus, setCameraStatus] = useState("Kamera belum aktif.");
  const [validating, setValidating] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [logs, setLogs] = useState([]);
  const [logSearch, setLogSearch] = useState("");
  const [logFilter, setLogFilter] = useState("");
  const [zoneSummary, setZoneSummary] = useState({ scannedToday: 0, expectedToday: 0 });

  const loadZoneSummary = () => {
    if (!canScan) return;
    apiRequest(`/api/tickets/zone-summary?zone=${encodeURIComponent(zone)}`, { area: "admin" })
      .then((res) => setZoneSummary({ scannedToday: res.scannedToday || 0, expectedToday: res.expectedToday || 0 }))
      .catch(() => {});
  };

  useEffect(() => {
    if (canScan) loadZoneSummary();
  }, [canScan, zone]);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [offlineState, setOfflineState] = useState(() => loadOfflineScanState(offlineStorageKey));
  const [offlineSyncing, setOfflineSyncing] = useState(false);
  const [manifestLoading, setManifestLoading] = useState(false);

  const qrInstanceRef = useRef(null);
  const busyScanRef = useRef(false);
  const lastScannedRef = useRef({ text: "", at: 0 });
  const syncingRef = useRef(false);
  const syncPendingScansRef = useRef(() => {});

  const updateOfflineState = useCallback((nextState) => {
    const currentState = loadOfflineScanState(offlineStorageKey);
    const updatedState = typeof nextState === "function" ? nextState(currentState) : nextState;
    saveOfflineScanState(offlineStorageKey, updatedState);
    setOfflineState(updatedState);
  }, [offlineStorageKey]);

  const refreshOfflineManifest = async () => {
    if (!navigator.onLine) {
      toast("Koneksi internet diperlukan untuk menyiapkan data tiket offline.", "error");
      return;
    }
    setManifestLoading(true);
    try {
      const date = todayJakarta();
      const result = await apiRequest(`/api/tickets/offline-manifest?date=${date}`, { area: "admin" });
      updateOfflineState((current) => {
        const manifests = Object.fromEntries(
          Object.entries(current.manifests || {}).filter(
            ([manifestDate, cached]) =>
              Date.parse(cached.manifest?.expiresAt) > Date.now() ||
              current.pendingScans.some((scan) => scan.visitDate === manifestDate),
          ),
        );
        const scannedTicketIds = Object.fromEntries(
          Object.entries(current.scannedTicketIds || {}).filter(
            ([scanDate]) =>
              scanDate === date || current.pendingScans.some((scan) => scan.visitDate === scanDate),
          ),
        );
        manifests[date] = result;
        return { ...current, manifest: result, manifests, scannedTicketIds };
      });
      toast(`${result.manifest.tickets.length} tiket hari ini disiapkan untuk pemindaian offline.`);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setManifestLoading(false);
    }
  };

  const syncPendingScans = useCallback(async () => {
    if (!navigator.onLine || syncingRef.current || !offlineState.pendingScans.length) return;
    const firstSyncable = offlineState.pendingScans.find((scan) => offlineState.manifests?.[scan.visitDate]);
    if (!firstSyncable) {
      toast("Data offline untuk check-in tertunda tidak ditemukan. Petugas perlu memeriksanya.", "error");
      return;
    }
    const visitDate = firstSyncable.visitDate;
    const manifest = offlineState.manifests?.[visitDate];
    const batch = offlineState.pendingScans.filter((scan) => scan.visitDate === visitDate).slice(0, 30);
    syncingRef.current = true;
    setOfflineSyncing(true);
    try {
      const result = await apiRequest("/api/tickets/offline-sync", {
        method: "POST",
        body: {
          manifest: manifest.signature,
          scannerId: deviceId,
          scans: batch,
        },
        area: "admin",
      });
      const syncedResults = result.results || [];
      const syncedIds = new Set(syncedResults.map((item) => item.scanId));
      updateOfflineState((current) => ({
        ...current,
        pendingScans: current.pendingScans.filter((item) => !syncedIds.has(item.scanId)),
        syncResults: [...current.syncResults, ...syncedResults].slice(-100),
      }));
      const successful = syncedResults.filter((item) => item.ok).length;
      const rejected = syncedResults.length - successful;
      const logWarnings = syncedResults.filter((item) => item.warning).length;
      const remaining = loadOfflineScanState(offlineStorageKey).pendingScans.length;
      toast(
        `${successful} check-in tersinkron${rejected ? `, ${rejected} perlu pemeriksaan petugas` : ""}${logWarnings ? `, ${logWarnings} log gagal disimpan` : ""}${remaining ? `. ${remaining} masih menunggu; lanjutkan setelah satu menit` : "."}`,
        rejected || logWarnings ? "error" : "success",
      );
    } catch (err) {
      toast(`Sinkronisasi belum berhasil: ${err.message}`, "error");
    } finally {
      syncingRef.current = false;
      setOfflineSyncing(false);
    }
  }, [deviceId, offlineState, offlineStorageKey, updateOfflineState, toast]);

  useEffect(() => {
    if (!adminUser) {
      navigate("/admin-login", { replace: true });
    }
  }, [adminUser, navigate]);

  useEffect(() => {
    syncPendingScansRef.current = syncPendingScans;
  }, [syncPendingScans]);

  useEffect(() => {
    const updateConnection = () => {
      const online = navigator.onLine;
      setIsOnline(online);
      if (online) window.setTimeout(() => syncPendingScansRef.current(), 0);
    };
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    return () => {
      window.removeEventListener("online", updateConnection);
      window.removeEventListener("offline", updateConnection);
    };
  }, []);

  const loadLogs = useCallback(async () => {
    if (!canSeeLogs) return;
    try {
      const res = await apiRequest("/api/admin/scan-logs", { area: "admin" });
      setLogs(res.logs || []);
    } catch {
      // ignore
    }
  }, [canSeeLogs]);

  useEffect(() => {
    if (canScan && canSeeLogs) loadLogs();
  }, [canScan, canSeeLogs, loadLogs]);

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

  const offlineManifestReady =
    offlineState.manifest?.manifest?.date === todayJakarta();
  const offlineSyncIssues = offlineState.syncResults
    .filter((item) => !item.ok || item.warning)
    .filter((item) => item.visitDate === todayJakarta())
    .slice(-5);

  const runOfflineValidation = (rawValue) => {
    const currentState = loadOfflineScanState(offlineStorageKey);
    const match = findOfflineTicket(rawValue, currentState.manifest);
    if (!match) {
      setScanResult({
        ok: false,
        message: "Tiket tidak ada atau data offline belum disiapkan untuk hari ini.",
        checks: [],
      });
      toast("Tidak dapat mengizinkan masuk: sinkronkan data tiket saat online atau hubungi petugas.", "error");
      return;
    }

    const ticketId = match.ticket.ticketId;
    if (
      currentState.pendingScans.some((scan) => scan.ticketId === ticketId) ||
      currentState.syncResults.some((scan) => scan.ticketId === ticketId) ||
      currentState.scannedTicketIds?.[currentState.manifest.manifest.date]?.includes(ticketId)
    ) {
      setScanResult({
        ok: false,
        message: "Tiket ini sudah dipindai pada perangkat ini.",
        checks: [{ key: "duplicate", label: "Tiket belum pernah dipindai perangkat ini", ok: false }],
        ticket: { id: ticketId, orderCode: match.ticket.orderCode, status: "check-in tercatat" },
      });
      toast("Tiket ini sudah dipindai pada perangkat ini.", "error");
      return;
    }

    const scan = {
      scanId: createOfflineScanId(),
      ticketId,
      visitDate: currentState.manifest.manifest.date,
      scannedAt: new Date().toISOString(),
      qrToken: match.qrToken,
      scannerId: deviceId,
    };
    try {
      updateOfflineState((current) => ({
        ...current,
        pendingScans: [...current.pendingScans, scan],
        scannedTicketIds: {
          ...current.scannedTicketIds,
          [scan.visitDate]: [
            ...(current.scannedTicketIds?.[scan.visitDate] || []),
            ticketId,
          ],
        },
      }));
    } catch (err) {
      setScanResult({
        ok: false,
        message: "Check-in tidak tersimpan pada perangkat.",
        checks: [],
      });
      toast(`Tidak dapat menyimpan check-in offline: ${err.message}`, "error");
      return;
    }
    setScanResult({
      ok: true,
      offlinePending: true,
      message: "Tiket cocok dengan data tersinkron. Check-in tersimpan di perangkat dan menunggu sinkronisasi server.",
      checks: [
        { key: "manifest", label: "Tiket tercantum pada data offline bertanda tangan", ok: true },
        { key: "date", label: "Tanggal kunjungan adalah hari ini", ok: true },
        { key: "sync", label: "Check-in sudah dikonfirmasi server", ok: false, detail: "Menunggu koneksi dan sinkronisasi." },
      ],
      ticket: { id: ticketId, orderCode: match.ticket.orderCode, status: "menunggu sinkronisasi" },
    });
    toast("Tiket cocok. Check-in disimpan offline dan akan disinkronkan saat online.");
  };

  const runValidation = async (rawValue) => {
    const clean = String(rawValue || "").trim();
    if (!clean) {
      toast("Isi token QR atau ID tiket dulu.", "error");
      return;
    }
    if (!navigator.onLine) {
      runOfflineValidation(clean);
      return;
    }
    setValidating(true);
    try {
      const payload = clean.startsWith("T1.")
        ? { token: clean, scannerId: deviceId, zone }
        : { ticketId: clean, scannerId: deviceId, zone };
      const res = await apiRequest("/api/tickets/validate", {
        method: "POST",
        body: payload,
        area: "admin",
      });
      setScanResult(res);
      playScanSound(res.ok);
      if (res.ok) toast("Tiket sah. Pengunjung boleh masuk.");
      else toast(res.message || "Tiket ditolak.", "error");
      loadZoneSummary();
      await loadLogs();
    } catch (err) {
      if (err.isNetworkError) runOfflineValidation(clean);
      else toast(err.message, "error");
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
        { fps: 15 },
        async (decodedText) => {
          if (busyScanRef.current) return;
          const now = Date.now();
          if (lastScannedRef.current.text === decodedText && now - lastScannedRef.current.at < 1500) return;
          lastScannedRef.current = { text: decodedText, at: now };
          busyScanRef.current = true;
          try {
            setManualInput(decodedText);
            await runValidation(decodedText);
          } finally {
            busyScanRef.current = false;
          }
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

      <div className="stat-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, marginBottom: 20 }}>
        <article className="card stat-card">
          <span>Scanned Visitors Today ({zone})</span>
          <strong>{zoneSummary.scannedToday}</strong>
        </article>
        <article className="card stat-card">
          <span>Expected Visitors Today ({zone})</span>
          <strong>{zoneSummary.expectedToday}</strong>
        </article>
      </div>

      <div className="two-column">
        <section className="card card-pad scanner-card">
          <h2>Pemindai Kamera & Manual</h2>
          <div className={`alert ${isOnline ? "alert-info" : "alert-error"}`} role="status">
            <strong>{isOnline ? "Online" : "Offline"}</strong>
            <span>
              {offlineManifestReady
                ? ` Data offline tersedia: ${offlineState.manifest.manifest.tickets.length} tiket.`
                : " Data tiket hari ini belum siap untuk mode offline."}
            </span>
            {offlineState.pendingScans.length > 0 && (
              <span> {offlineState.pendingScans.length} check-in menunggu sinkronisasi.</span>
            )}
          </div>
          {offlineSyncIssues.length > 0 && (
            <div className="alert alert-error">
              <strong>Hasil sinkronisasi perlu diperiksa:</strong>
              <ul style={{ marginBottom: 0 }}>
                {offlineSyncIssues.map((item, index) => (
                  <li key={`${item.ticketId}-${index}`}>
                    {item.ticketId}: {item.message || item.warning}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="field-row">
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
            <div className="field">
              <label htmlFor="scan-zone">Lokasi / Wahana</label>
              <select
                id="scan-zone"
                value={zone}
                disabled={Boolean(adminUser?.allowedZone)}
                onChange={(e) => {
                  setZone(e.target.value);
                  localStorage.setItem("tmii-scanner-zone", e.target.value);
                }}
              >
                <option value="tiket-masuk">Tiket Masuk Gerbang</option>
                <option value="anjungan">Anjungan Daerah</option>
                <option value="museum-indonesia">Museum Indonesia</option>
                <option value="kereta-gantung">Kereta Gantung</option>
                <option value="teater-keong-mas">Teater IMAX Keong Mas</option>
                <option value="sepeda-biasa">Sepeda Kayuh</option>
                <option value="sepeda-listrik">Sepeda Listrik</option>
                <option value="bebek-bebekan">Perahu Bebek-Bebekan</option>
              </select>
            </div>
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
            <button
              className="btn btn-outline"
              type="button"
              onClick={refreshOfflineManifest}
              disabled={!isOnline || manifestLoading}
            >
              {manifestLoading ? "Menyiapkan..." : "Sinkronkan data tiket"}
            </button>
            {offlineState.pendingScans.length > 0 && (
              <button
                className="btn btn-outline"
                type="button"
                onClick={syncPendingScans}
                disabled={!isOnline || offlineSyncing}
              >
                {offlineSyncing ? "Mengirim check-in..." : "Sinkronkan check-in"}
              </button>
            )}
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
                {scanResult.offlinePending && (
                  <p style={{ margin: "6px 0 0" }}>
                    Check-in ini belum dikonfirmasi server. Jika konflik saat sinkronisasi, petugas perlu memeriksanya.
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

function playScanSound(ok) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const playTone = (freq, start, dur) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = ok ? "sine" : "sawtooth";
      osc.frequency.setValueAtTime(freq, ctx.currentTime + start);
      gain.gain.setValueAtTime(0.18, ctx.currentTime + start);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + start);
      osc.stop(ctx.currentTime + start + dur);
    };
    if (ok) {
      playTone(880, 0, 0.12);
      playTone(1174, 0.12, 0.18);
    } else {
      playTone(260, 0, 0.16);
      playTone(190, 0.18, 0.24);
    }
  } catch {
    // ignore audio errors
  }
}
