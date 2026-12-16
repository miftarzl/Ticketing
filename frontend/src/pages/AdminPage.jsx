import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { useApp } from "../context/AppContext";
import { apiRequest, formatIDR, formatVisitDate, sha256, visitorsText } from "../lib/api";
import { qrImageDataURL } from "../lib/pdfTicket";

export function AdminPage({ defaultTab = "overview" }) {
  const { adminUser, catalog, hasPermission, logout, getOrderTotal, ticketById, toast } = useApp();
  const navigate = useNavigate();

  const [tab, setTab] = useState(defaultTab);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState(null);
  const [overview, setOverview] = useState(null);
  const [revenue, setRevenue] = useState(null);
  const [users, setUsers] = useState([]);
  const [orders, setOrders] = useState([]);
  const [roles, setRoles] = useState([]);
  const [permCatalog, setPermCatalog] = useState([]);
  const [scanLogs, setScanLogs] = useState([]);
  const [stockItems, setStockItems] = useState([]);
  const [stockSlots, setStockSlots] = useState([]);
  const [savingStocks, setSavingStocks] = useState(false);
  const [rewards, setRewards] = useState([]);
  const [partnerSettings, setPartnerSettings] = useState({
    vouchersUrl: "",
    transfersUrl: "",
    apiKey: "",
    secret: "",
    apiKeyConfigured: false,
    secretConfigured: false,
    clearApiKey: false,
    clearSecret: false,
  });
  const [savingPartnerSettings, setSavingPartnerSettings] = useState(false);
  const [testingPartnerConnection, setTestingPartnerConnection] = useState(false);
  const [partnerConnectionResults, setPartnerConnectionResults] = useState(null);
  const [partnerConnectionError, setPartnerConnectionError] = useState("");
  const [attractions, setAttractions] = useState([]);
  const [visitorsReport, setVisitorsReport] = useState(null);
  const [userGroup, setUserGroup] = useState("staff"); // staff | visitors

  const [userQuery, setUserQuery] = useState("");
  const [orderQuery, setOrderQuery] = useState("");
  const [modal, setModal] = useState(null); // { type: 'createUser'|'editUser'|'resetPass'|'editOrder'|'createRole'|'editRole', data }

  useEffect(() => {
    if (!adminUser) {
      navigate("/admin-login", { replace: true });
      return;
    }
    if (adminUser.mustChangePassword) {
      navigate("/change-password", { replace: true });
      return;
    }
  }, [adminUser, navigate]);

  const loadAll = async () => {
    if (!adminUser) return;
    setLoading(true);
    try {
      const tasks = [];
      if (hasPermission("dashboard", "admin")) {
        tasks.push(apiRequest("/api/admin/stats", { area: "admin" }).then((r) => setStats(r.stats)));
        tasks.push(apiRequest("/api/admin/overview", { area: "admin" }).then((r) => setOverview(r.overview)));
        tasks.push(apiRequest("/api/admin/visitors", { area: "admin" }).then((r) => setVisitorsReport(r)));
        tasks.push(apiRequest("/api/admin/attractions", { area: "admin" }).then((r) => setAttractions(r.items || [])));
        tasks.push(
          apiRequest("/api/admin/stocks", { area: "admin" }).then((r) => {
            setStockItems(r.items || []);
            setStockSlots(r.timeSlots?.length ? r.timeSlots : catalog.timeSlots || ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"]);
          }),
        );
      }
      if (hasPermission("revenue", "admin")) {
        tasks.push(apiRequest("/api/admin/revenue", { area: "admin" }).then((r) => setRevenue(r.revenue)));
      }
      if (hasPermission("users.read", "admin")) {
        tasks.push(apiRequest("/api/admin/users", { area: "admin" }).then((r) => setUsers(r.users || [])));
      }
      if (hasPermission("orders.read", "admin")) {
        tasks.push(apiRequest("/api/admin/orders", { area: "admin" }).then((r) => setOrders(r.orders || [])));
      }
      if (hasPermission("roles.manage", "admin") || hasPermission("users.read", "admin")) {
        tasks.push(
          apiRequest("/api/admin/roles", { area: "admin" }).then((r) => {
            setRoles(r.roles || []);
            setPermCatalog(r.catalog || []);
          }),
        );
      }
      if (hasPermission("roles.manage", "admin")) {
        tasks.push(apiRequest("/api/loyalty/rewards?all=1", { area: "admin" }).then((r) => setRewards(r.rewards || [])));
        tasks.push(
          apiRequest("/api/admin/loyalty/partner", { area: "admin" }).then((r) => {
            setPartnerSettings((current) => ({ ...current, ...r.settings, apiKey: "", secret: "", clearApiKey: false, clearSecret: false }));
          }),
        );
      }
      if (hasPermission("logs", "admin")) {
        tasks.push(apiRequest("/api/admin/scan-logs", { area: "admin" }).then((r) => setScanLogs(r.logs || [])));
      }
      await Promise.all(tasks);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  const testPartnerConnection = async () => {
    setTestingPartnerConnection(true);
    setPartnerConnectionResults(null);
    setPartnerConnectionError("");
    try {
      const result = await apiRequest("/api/admin/loyalty/partner/test", {
        method: "POST",
        area: "admin",
      });
      setPartnerConnectionResults(result.results);
    } catch (err) {
      setPartnerConnectionError(err.message);
    } finally {
      setTestingPartnerConnection(false);
    }
  };

  useEffect(() => {
    if (adminUser) loadAll();
  }, [adminUser]);

  if (!adminUser) return null;

  const exportRevenueCSV = () => {
    if (!revenue) return;
    const rows = [
      ["Periode", "Pendapatan (IDR)"],
      ["Hari ini", revenue.cards.today.total],
      ["Minggu ini", revenue.cards.week.total],
      ["Bulan ini", revenue.cards.month.total],
      [],
      ["Tiket", "Qty", "Pendapatan (IDR)"],
      ...(revenue.perItem || []).map((i) => [i.name, i.qty, i.total]),
    ];
    const csv = rows.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "laporan-pendapatan-tmii.csv";
    a.click();
    URL.revokeObjectURL(url);
    toast("Laporan pendapatan diunduh.");
  };

  const filteredUsers = users.filter((u) => {
    const isCustomer = (u.role || "user") === "user";
    if (userGroup === "staff" && isCustomer) return false;
    if (userGroup === "visitors" && !isCustomer) return false;
    const q = userQuery.trim().toLowerCase();
    if (!q) return true;
    return [u.name, u.email, u.whatsapp, u.role, u.allowedZone].join(" ").toLowerCase().includes(q);
  });

  const filteredOrders = orders.filter((o) => {
    const q = orderQuery.trim().toLowerCase();
    if (!q) return true;
    return [o.code, o.buyer?.name, o.buyer?.email, o.status, o.date].join(" ").toLowerCase().includes(q);
  });

  return (
    <div className="admin-shell">
      {sidebarOpen && (
        <button
          className="admin-sidebar-backdrop"
          type="button"
          aria-label="Tutup menu admin"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside id="admin-sidebar" className={`admin-side${sidebarOpen ? " is-open" : ""}`}>
        <div className="admin-side-heading">
          <div className="brand" style={{ color: "#fff" }}>
            TMII Panel
          </div>
          <button
            className="admin-side-close"
            type="button"
            aria-label="Tutup menu admin"
            onClick={() => setSidebarOpen(false)}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="small" style={{ opacity: 0.85 }}>
          <div><strong>{adminUser.name}</strong></div>
          <div>{adminUser.email}</div>
          <div>Role: {adminUser.role}</div>
        </div>
        <nav style={{ display: "grid", gap: 6 }}>
          {hasPermission("dashboard", "admin") && (
            <button className={`btn ${tab === "overview" ? "btn-accent" : "btn-ghost"}`} style={{ justifyContent: "flex-start", color: "#fff" }} onClick={() => { setTab("overview"); setSidebarOpen(false); }}>
              Overview
            </button>
          )}
          {hasPermission("orders.read", "admin") && (
            <button className={`btn ${tab === "orders" ? "btn-accent" : "btn-ghost"}`} style={{ justifyContent: "flex-start", color: "#fff" }} onClick={() => { setTab("orders"); setSidebarOpen(false); }}>
              Orders
            </button>
          )}
          {hasPermission("orders.update", "admin") && (
            <>
              <button className={`btn ${tab === "stocks" ? "btn-accent" : "btn-ghost"}`} style={{ justifyContent: "flex-start", color: "#fff" }} onClick={() => { setTab("stocks"); setSidebarOpen(false); }}>
                Rental Stock
              </button>
              <button className={`btn ${tab === "attractions" ? "btn-accent" : "btn-ghost"}`} style={{ justifyContent: "flex-start", color: "#fff" }} onClick={() => { setTab("attractions"); setSidebarOpen(false); }}>
                Attractions &amp; Points
              </button>
            </>
          )}
          {hasPermission("users.read", "admin") && (
            <button className={`btn ${tab === "users" ? "btn-accent" : "btn-ghost"}`} style={{ justifyContent: "flex-start", color: "#fff" }} onClick={() => { setTab("users"); setSidebarOpen(false); }}>
              Users
            </button>
          )}
          {hasPermission("roles.manage", "admin") && (
            <>
              <button className={`btn ${tab === "roles" ? "btn-accent" : "btn-ghost"}`} style={{ justifyContent: "flex-start", color: "#fff" }} onClick={() => { setTab("roles"); setSidebarOpen(false); }}>
                Roles & Permissions
              </button>
              <button className={`btn ${tab === "loyalty" ? "btn-accent" : "btn-ghost"}`} style={{ justifyContent: "flex-start", color: "#fff" }} onClick={() => { setTab("loyalty"); setSidebarOpen(false); }}>
                Loyalty Rewards
              </button>
            </>
          )}
          {hasPermission("logs", "admin") && (
            <button className={`btn ${tab === "logs" ? "btn-accent" : "btn-ghost"}`} style={{ justifyContent: "flex-start", color: "#fff" }} onClick={() => { setTab("logs"); setSidebarOpen(false); }}>
              Scan Logs
            </button>
          )}
          {hasPermission("scan", "admin") && (
            <Link className="btn btn-outline" to="/scan" style={{ marginTop: 8 }}>
              Open Gate Scanner
            </Link>
          )}
        </nav>
        <div style={{ marginTop: "auto", display: "grid", gap: 8 }}>
          <Link className="btn btn-ghost" style={{ color: "#fff", justifyContent: "flex-start" }} to="/">
            View Main Site
          </Link>
          <button
            className="btn btn-outline"
            type="button"
            onClick={async () => {
              await logout("admin");
              navigate("/admin-login", { replace: true });
            }}
          >
            Logout
          </button>
        </div>
      </aside>

      <main className="admin-main">
        <div className="admin-mobile-bar">
          <button
            className={`admin-menu-toggle${sidebarOpen ? " is-open" : ""}`}
            type="button"
            aria-label={sidebarOpen ? "Tutup menu admin" : "Buka menu admin"}
            aria-expanded={sidebarOpen}
            aria-controls="admin-sidebar"
            onClick={() => setSidebarOpen((open) => !open)}
          >
            {sidebarOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>
          <strong>TMII Panel</strong>
        </div>
        <div className="admin-content-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h1 style={{ margin: 0 }}>
            {tab === "overview" && "Operational Overview"}
            {tab === "orders" && "Manage Orders"}
            {tab === "stocks" && "Manage Rental Stock"}
            {tab === "attractions" && "Manage Attractions & Loyalty Points"}
            {tab === "users" && "Manage Users"}
            {tab === "roles" && "Roles & Permissions"}
            {tab === "loyalty" && "Manage Loyalty Rewards"}
            {tab === "logs" && "Scan Logs"}
          </h1>
          <span className="status-tag status-paid">Firestore Connected</span>
        </div>

        {loading ? (
          <div className="card card-pad"><p className="muted">Memuat data dari Firestore...</p></div>
        ) : (
          <>
            {tab === "overview" && (
              <div style={{ display: "grid", gap: 20 }}>
                {stats && (
                  <div className="stat-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 16 }}>
                    <article className="card stat-card"><span>Registered Visitors</span><strong>{stats.visitors ?? stats.users}</strong></article>
                    <article className="card stat-card"><span>Total Staff</span><strong>{stats.staff ?? 0}</strong></article>
                    <article className="card stat-card"><span>Total Orders</span><strong>{stats.orders}</strong></article>
                    <article className="card stat-card"><span>Paid Orders</span><strong>{stats.paid}</strong></article>
                    <article className="card stat-card"><span>Unpaid Orders</span><strong>{stats.unpaid}</strong></article>
                    {overview && (
                      <>
                        <article className="card stat-card"><span>Tickets Sold</span><strong>{overview.ticketsSold}</strong></article>
                        <article className="card stat-card"><span>Total Check-ins</span><strong>{overview.checkins}</strong></article>
                      </>
                    )}
                  </div>
                )}

                {revenue && (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16 }}>
                    <article className="card stat-card"><span>Pendapatan hari ini</span><strong>{formatIDR(revenue.cards.today.total)}</strong></article>
                    <article className="card stat-card"><span>Pendapatan minggu ini</span><strong>{formatIDR(revenue.cards.week.total)}</strong></article>
                    <article className="card stat-card"><span>Pendapatan bulan ini</span><strong>{formatIDR(revenue.cards.month.total)}</strong></article>
                    <article className="card stat-card export-card">
                      <span>Laporan keuangan</span>
                      <button className="btn btn-outline" type="button" onClick={exportRevenueCSV}>Unduh laporan (CSV)</button>
                    </article>
                  </div>
                )}

                {overview && (
                  <div className="admin-content-grid">
                    <article className="card chart-card">
                      <h3>Pesanan Lunas (14 Hari Terakhir)</h3>
                      <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 130, paddingTop: 12 }}>
                        {(overview.dailyOrders || []).map((d) => {
                          const max = Math.max(1, ...(overview.dailyOrders || []).map((x) => x.orders));
                          const h = Math.max(6, Math.round((d.orders / max) * 100));
                          return (
                            <div key={d.date} title={`${d.label}: ${d.orders} pesanan`} style={{ flex: 1, display: "grid", gap: 4, justifyItems: "center" }}>
                              <div style={{ width: "100%", height: h, background: "var(--green-700)", borderRadius: 4 }} />
                              <span className="small muted" style={{ fontSize: 10 }}>{d.label.split(" ")[0]}</span>
                            </div>
                          );
                        })}
                      </div>
                    </article>
                    <article className="card chart-card">
                      <h3>Check-in per Gerbang</h3>
                      {!(overview.gates || []).length ? (
                        <p className="muted small">Belum ada check-in tercatat.</p>
                      ) : (
                        <div style={{ display: "grid", gap: 8 }}>
                          {overview.gates.map((g) => (
                            <div key={g.gate} style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
                              <span>{g.gate}</span>
                              <strong>{g.count}</strong>
                            </div>
                          ))}
                        </div>
                      )}
                    </article>
                  </div>
                )}

                {visitorsReport?.zones?.length > 0 && (() => {
                  const totalScanned = visitorsReport.zones.reduce((s, z) => s + (z.scannedToday || 0), 0);
                  const totalExpected = visitorsReport.zones.reduce((s, z) => s + (z.expectedTotal || 0), 0);
                  const scannedPct = totalExpected > 0 ? Math.min(100, Math.round((totalScanned / totalExpected) * 100)) : 0;
                  const pending = Math.max(0, totalExpected - totalScanned);
                  return (
                    <div className="admin-content-grid">
                      <article className="card chart-card" style={{ display: "flex", alignItems: "center", gap: 24, flexWrap: "wrap" }}>
                        <div
                          aria-label={`Check-in ratio ${scannedPct}%`}
                          style={{
                            width: 132,
                            height: 132,
                            borderRadius: "50%",
                            background: `conic-gradient(var(--green-700) 0% ${scannedPct}%, var(--sand-strong) ${scannedPct}% 100%)`,
                            display: "grid",
                            placeItems: "center",
                            flexShrink: 0,
                          }}
                        >
                          <div
                            style={{
                              width: 86,
                              height: 86,
                              borderRadius: "50%",
                              background: "var(--white)",
                              display: "grid",
                              placeItems: "center",
                              fontWeight: 800,
                              fontSize: 20,
                              color: "var(--green-950)",
                            }}
                          >
                            {scannedPct}%
                          </div>
                        </div>
                        <div style={{ display: "grid", gap: 6 }}>
                          <h3 style={{ margin: 0 }}>Buyers vs Arrived Visitors</h3>
                          <div className="small">
                            <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: "var(--green-700)", marginRight: 6 }} />
                            Arrived / Scanned Today: <strong>{totalScanned}</strong>
                          </div>
                          <div className="small">
                            <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: "var(--sand-strong)", marginRight: 6 }} />
                            Not Yet Arrived: <strong>{pending}</strong> (of {totalExpected} expected)
                          </div>
                        </div>
                      </article>

                      <article className="card chart-card">
                        <h3>Daily Scanned Visitors (14 Days)</h3>
                        <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 120, paddingTop: 12 }}>
                          {(visitorsReport.daily || []).map((d) => {
                            const max = Math.max(1, ...(visitorsReport.daily || []).map((x) => x.visitors));
                            const h = Math.max(6, Math.round((d.visitors / max) * 95));
                            return (
                              <div key={d.date} title={`${d.label}: ${d.visitors} visitors`} style={{ flex: 1, display: "grid", gap: 4, justifyItems: "center" }}>
                                <div style={{ width: "100%", height: h, background: "var(--tosca)", borderRadius: 4 }} />
                                <span className="small muted" style={{ fontSize: 10 }}>{d.label.split(" ")[0]}</span>
                              </div>
                            );
                          })}
                        </div>
                      </article>
                    </div>
                  );
                })()}

                {visitorsReport?.zones?.length > 0 && (
                  <div className="card card-pad">
                    <h3>Visitor Monitoring by Attraction ({visitorsReport.date})</h3>
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr><th>Attraction / Gate</th><th>Scanned Today</th><th>Expected Visitors (Paid Tickets)</th></tr>
                        </thead>
                        <tbody>
                          {visitorsReport.zones.map((z) => (
                            <tr key={z.id}>
                              <td><strong>{z.name}</strong></td>
                              <td>{z.scannedToday} visitors</td>
                              <td>{z.expectedTotal} visitors</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {revenue?.perItem?.length > 0 && (
                  <div className="card card-pad">
                    <h3>Pendapatan per Tiket</h3>
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead><tr><th>Tiket</th><th>Terjual</th><th>Total Pendapatan</th></tr></thead>
                        <tbody>
                          {revenue.perItem.map((it) => (
                            <tr key={it.id}><td>{it.name}</td><td>{it.qty}</td><td>{formatIDR(it.total)}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === "orders" && (
              <div className="card card-pad">
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
                  <input
                    type="search"
                    placeholder="Cari kode, nama, email..."
                    value={orderQuery}
                    onChange={(e) => setOrderQuery(e.target.value)}
                    style={{ padding: "10px 14px", border: "1px solid var(--line)", borderRadius: 8, minWidth: 260 }}
                  />
                </div>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr><th>Kode</th><th>Pemesan</th><th>Tiket</th><th>Tanggal</th><th>Status</th><th>Total</th><th>Aksi</th></tr>
                    </thead>
                    <tbody>
                      {filteredOrders.map((o) => (
                        <tr key={o.code}>
                          <td><strong>{o.code}</strong></td>
                          <td>{o.buyer?.name}<br /><span className="small muted">{o.buyer?.email}</span></td>
                          <td>{(o.items || []).map((i) => `${i.qty}x ${ticketById(i.id)?.name || i.id}`).join(", ")}</td>
                          <td>{formatVisitDate(o.date)}</td>
                          <td>{o.status}</td>
                          <td>{formatIDR(getOrderTotal(o))}</td>
                          <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            <button className="btn btn-outline" onClick={() => setModal({ type: "viewOrder", data: { ...o } })}>Detail Tiket</button>
                            {hasPermission("orders.delete", "admin") && (
                              <button
                                className="btn btn-ghost"
                                onClick={async () => {
                                  if (!window.confirm(`Hapus pesanan ${o.code}?`)) return;
                                  try {
                                    await apiRequest(`/api/admin/orders/${o.code}`, { method: "DELETE", area: "admin" });
                                    toast("Pesanan dihapus.");
                                    loadAll();
                                  } catch (e) {
                                    toast(e.message, "error");
                                  }
                                }}
                              >
                                Hapus
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === "stocks" && (
              <div className="card card-pad">
                <p className="muted" style={{ marginBottom: 16 }}>
                  Set available unit quota per hour for bicycles, electric bicycles, and duck boats.
                </p>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setSavingStocks(true);
                    try {
                      const slotStocks = {};
                      stockItems.forEach((it) => {
                        slotStocks[it.id] = it.slotStocks || {};
                      });
                      await apiRequest("/api/admin/stocks", {
                        method: "PUT",
                        body: { slotStocks },
                        area: "admin",
                      });
                      toast("Hourly rental stock updated.");
                    } catch (err) {
                      toast(err.message, "error");
                    } finally {
                      setSavingStocks(false);
                    }
                  }}
                >
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Rental Item</th>
                          <th>Set All Hours</th>
                          {stockSlots.map((slot) => (
                            <th key={slot}>{slot}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {stockItems.map((it) => (
                          <tr key={it.id}>
                            <td>
                              <strong>{it.name}</strong>
                              <br />
                              <span className="small muted">{formatIDR(it.price)} / {it.unit}</span>
                            </td>
                            <td>
                              <input
                                type="number"
                                min="0"
                                placeholder="All"
                                title="Isi untuk menyamakan semua jam"
                                onChange={(e) => {
                                  if (e.target.value === "") return;
                                  const val = Math.max(0, Number(e.target.value) || 0);
                                  const nextSlots = {};
                                  stockSlots.forEach((s) => {
                                    nextSlots[s] = val;
                                  });
                                  setStockItems((prev) =>
                                    prev.map((x) => (x.id === it.id ? { ...x, slotStocks: nextSlots } : x)),
                                  );
                                }}
                                style={{ width: 70, padding: "6px 8px", border: "1px solid var(--green-700)", borderRadius: 6, background: "var(--green-100)" }}
                              />
                            </td>
                            {stockSlots.map((slot) => (
                              <td key={slot}>
                                <input
                                  type="number"
                                  min="0"
                                  value={it.slotStocks?.[slot] ?? 0}
                                  onChange={(e) => {
                                    const val = Math.max(0, Number(e.target.value) || 0);
                                    setStockItems((prev) =>
                                      prev.map((x) =>
                                        x.id === it.id
                                          ? { ...x, slotStocks: { ...(x.slotStocks || {}), [slot]: val } }
                                          : x,
                                      ),
                                    );
                                  }}
                                  style={{ width: 62, padding: "6px 8px", border: "1px solid var(--line)", borderRadius: 6 }}
                                />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div style={{ marginTop: 16 }}>
                    <button className="btn btn-primary" type="submit" disabled={savingStocks}>
                      {savingStocks ? "Saving..." : "Save Hourly Stock"}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {tab === "attractions" && (
              <div className="card card-pad">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 12 }}>
                  <p className="muted" style={{ margin: 0 }}>
                    Create, edit, or delete attractions &amp; rentals. New rentals/attractions automatically appear on the Tickets &amp; Attractions pages.
                  </p>
                  <button
                    className="btn btn-primary"
                    onClick={() =>
                      setModal({
                        type: "createAttraction",
                        data: { name: "", description: "", price: 25000, category: "sewa", unit: "unit / jam", image: "assets/kereta-keliling.jpg", loyaltyPoints: 2, requiresSlot: true, defaultStock: 25 },
                      })
                    }
                  >
                    + Add Attraction / Rental
                  </button>
                </div>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr><th>Image</th><th>Attraction / Ticket</th><th>Category</th><th>Price</th><th>Loyalty Points</th><th>Actions</th></tr>
                    </thead>
                    <tbody>
                      {attractions.map((at) => (
                        <tr key={at.id}>
                          <td>
                            <img
                              src={at.image?.startsWith("http") || at.image?.startsWith("/") || at.image?.startsWith("data:") ? at.image : `/${at.image || "assets/danau-archipelago.jpg"}`}
                              alt={at.name}
                              style={{ width: 56, height: 40, objectFit: "cover", borderRadius: 6 }}
                            />
                          </td>
                          <td><strong>{at.name}</strong><br /><span className="small muted">{at.id}</span></td>
                          <td>{at.category}</td>
                          <td>{formatIDR(at.price)}</td>
                          <td><span className="status-tag status-paid">+{at.loyaltyPoints || 0} pts</span></td>
                          <td style={{ display: "flex", gap: 6 }}>
                            <button className="btn btn-outline" onClick={() => setModal({ type: "editAttraction", data: { ...at } })}>
                              Edit
                            </button>
                            <button
                              className="btn btn-ghost"
                              onClick={async () => {
                                if (!window.confirm(`Delete ${at.name}?`)) return;
                                try {
                                  await apiRequest(`/api/admin/attractions/${at.id}`, { method: "DELETE", area: "admin" });
                                  toast("Attraction deleted.");
                                  loadAll();
                                } catch (e) {
                                  toast(e.message, "error");
                                }
                              }}
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === "users" && (
              <div className="card card-pad">
                <div className="tabs" role="tablist" style={{ marginBottom: 16 }}>
                  <button type="button" aria-selected={userGroup === "staff"} onClick={() => setUserGroup("staff")}>
                    Staff &amp; Scanners
                  </button>
                  <button type="button" aria-selected={userGroup === "visitors"} onClick={() => setUserGroup("visitors")}>
                    Visitors / Customers
                  </button>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
                  <input
                    type="search"
                    placeholder="Search name, email, role..."
                    value={userQuery}
                    onChange={(e) => setUserQuery(e.target.value)}
                    style={{ padding: "10px 14px", border: "1px solid var(--line)", borderRadius: 8, minWidth: 260 }}
                  />
                  {hasPermission("users.create", "admin") && userGroup === "staff" && (
                    <button
                      className="btn btn-primary"
                      onClick={() => setModal({ type: "createUser", data: { name: "", email: "", whatsapp: "", role: "scanner", allowedZone: "", password: "" } })}
                    >
                      + Add Staff
                    </button>
                  )}
                </div>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Name</th>
                        <th>Email</th>
                        <th>WhatsApp</th>
                        <th>{userGroup === "staff" ? "Role" : "Orders"}</th>
                        <th>{userGroup === "staff" ? "Scanner Zone" : "Registered"}</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredUsers.map((u) => {
                        const userOrders = orders.filter(
                          (o) =>
                            (o.ownerEmail || "").toLowerCase() === (u.email || "").toLowerCase() ||
                            (o.buyer?.email || "").toLowerCase() === (u.email || "").toLowerCase(),
                        );
                        return (
                          <tr key={u.email}>
                            <td>{u.id}</td>
                            <td>{u.name}</td>
                            <td>{u.email}</td>
                            <td>{u.whatsapp}</td>
                            <td>
                              {userGroup === "staff" ? (
                                <span className="status-tag status-paid">{u.role}</span>
                              ) : (
                                <strong>{userOrders.length} orders</strong>
                              )}
                            </td>
                            <td>
                              {userGroup === "staff"
                                ? u.allowedZone || "All Zones"
                                : u.createdAt
                                  ? new Date(u.createdAt).toLocaleDateString("id-ID")
                                  : "-"}
                            </td>
                            <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                              {userGroup === "visitors" && (
                                <button
                                  className="btn btn-primary"
                                  onClick={() => setModal({ type: "visitorOrders", data: { user: u, orders: userOrders } })}
                                >
                                  View Orders
                                </button>
                              )}
                              {hasPermission("users.update", "admin") && (
                                <>
                                  <button className="btn btn-outline" onClick={() => setModal({ type: "editUser", data: { ...u } })}>Edit</button>
                                  <button className="btn btn-ghost" onClick={() => setModal({ type: "resetPass", data: { ...u, password: "" } })}>Reset Password</button>
                                </>
                              )}
                              {hasPermission("users.delete", "admin") && u.email !== adminUser.email && (
                                <button
                                  className="btn btn-ghost"
                                  onClick={async () => {
                                    if (!window.confirm(`Delete account ${u.email}?`)) return;
                                    try {
                                      await apiRequest(`/api/admin/users/${u.id}`, { method: "DELETE", area: "admin" });
                                      toast("User deleted.");
                                      loadAll();
                                    } catch (e) {
                                      toast(e.message, "error");
                                    }
                                  }}
                                >
                                  Delete
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === "roles" && (
              <div style={{ display: "grid", gap: 16 }}>
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button
                    className="btn btn-primary"
                    onClick={() => setModal({ type: "createRole", data: { name: "", label: "", permissions: [] } })}
                  >
                    + Tambah peran
                  </button>
                </div>
                {roles.filter((r) => r.name !== "user").map((r) => (
                  <section key={r.name} className="card card-pad">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
                      <div>
                        <h3 style={{ margin: 0 }}>{r.label} ({r.name})</h3>
                        <p className="small muted">{r.userCount} akun | {r.isSystem ? "Peran sistem" : "Peran kustom"}</p>
                      </div>
                      <div style={{ display: "flex", gap: 8 }}>
                        {r.name !== "superadmin" && (
                          <button className="btn btn-outline" onClick={() => setModal({ type: "editRole", data: { ...r } })}>Ubah izin</button>
                        )}
                        {r.name !== "superadmin" && (
                          <button
                            className="btn btn-ghost"
                            onClick={async () => {
                              if (!window.confirm(`Hapus peran ${r.label}?`)) return;
                              try {
                                await apiRequest(`/api/admin/roles/${r.name}`, { method: "DELETE", area: "admin" });
                                toast("Peran dihapus.");
                                loadAll();
                              } catch (e) {
                                toast(e.message, "error");
                              }
                            }}
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>
                  </section>
                ))}
              </div>
            )}

            {tab === "loyalty" && (
              <>
                <form
                  className="card card-pad"
                  style={{ marginBottom: 16 }}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setSavingPartnerSettings(true);
                    try {
                      const result = await apiRequest("/api/admin/loyalty/partner", {
                        method: "PUT",
                        area: "admin",
                        body: {
                          vouchersUrl: partnerSettings.vouchersUrl,
                          transfersUrl: partnerSettings.transfersUrl,
                          apiKey: partnerSettings.apiKey,
                          secret: partnerSettings.secret,
                          clearApiKey: partnerSettings.clearApiKey,
                          clearSecret: partnerSettings.clearSecret,
                        },
                      });
                      setPartnerSettings((current) => ({
                        ...current,
                        ...result.settings,
                        apiKey: "",
                        secret: "",
                        clearApiKey: false,
                        clearSecret: false,
                      }));
                      toast("Konfigurasi partner loyalty disimpan.");
                      testPartnerConnection();
                    } catch (err) {
                      toast(err.message, "error");
                    } finally {
                      setSavingPartnerSettings(false);
                    }
                  }}
                >
                  <h2 style={{ marginTop: 0 }}>Integrasi Partner Loyalty</h2>
                  <p className="muted">Nilai poin tetap Rp 100 per poin. HTTPS wajib untuk produksi. HTTP hanya bisa dipakai untuk tes development jika APP_ENV=development dan PARTNER_ALLOW_INSECURE_HTTP=true; jangan gunakan kredensial produksi melalui HTTP.</p>
                  <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 4 }}>
                    <div className="field" style={{ marginBottom: 10 }}>
                      <label>URL generate voucher</label>
                      <input style={{ boxSizing: "border-box" }} type="url" placeholder="https://partner.example/api/v1/partner/vouchersGenerate" value={partnerSettings.vouchersUrl} onChange={(e) => setPartnerSettings({ ...partnerSettings, vouchersUrl: e.target.value })} />
                      <p className="small muted">URL lengkap endpoint API voucher, bukan URL halaman dashboard partner.</p>
                    </div>
                    <div className="field" style={{ marginBottom: 10 }}>
                      <label>URL transfer wallet</label>
                      <input style={{ boxSizing: "border-box" }} type="url" placeholder="https://partner.example/api/v1/partner/transfersDirect" value={partnerSettings.transfersUrl} onChange={(e) => setPartnerSettings({ ...partnerSettings, transfersUrl: e.target.value })} />
                      <p className="small muted">URL lengkap endpoint API transfer dari dokumentasi partner.</p>
                    </div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 20, marginTop: 8 }}>
                    <div className="field" style={{ marginBottom: 8 }}>
                      <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                        <span>API Key</span>
                        {partnerSettings.apiKeyConfigured && <span className="status-tag status-paid">Sudah tersimpan</span>}
                      </label>
                      <input style={{ boxSizing: "border-box" }} type="password" autoComplete="new-password" placeholder={partnerSettings.apiKeyConfigured ? "Kosongkan untuk mempertahankan" : "Masukkan API Key partner"} value={partnerSettings.apiKey} onChange={(e) => setPartnerSettings({ ...partnerSettings, apiKey: e.target.value, clearApiKey: false })} />
                      <p className="small muted">API Key integrasi dari partner, bukan akun login dashboard.</p>
                      {partnerSettings.apiKeyConfigured && (
                        <label style={{ display: "inline-flex", width: "fit-content", alignItems: "center", gap: 8, marginTop: 2, cursor: "pointer", fontWeight: 500 }}>
                          <input type="checkbox" style={{ width: 18, height: 18, minHeight: 18, padding: 0, margin: 0, flexShrink: 0 }} checked={partnerSettings.clearApiKey} onChange={(e) => setPartnerSettings({ ...partnerSettings, clearApiKey: e.target.checked, apiKey: "" })} />
                          <span>Hapus API key</span>
                        </label>
                      )}
                    </div>
                    <div className="field" style={{ marginBottom: 8 }}>
                      <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                        <span>HMAC Secret</span>
                        {partnerSettings.secretConfigured && <span className="status-tag status-paid">Sudah tersimpan</span>}
                      </label>
                      <input style={{ boxSizing: "border-box" }} type="password" autoComplete="new-password" placeholder={partnerSettings.secretConfigured ? "Kosongkan untuk mempertahankan" : "Masukkan HMAC Secret partner"} value={partnerSettings.secret} onChange={(e) => setPartnerSettings({ ...partnerSettings, secret: e.target.value, clearSecret: false })} />
                      <p className="small muted">Secret HMAC pasangan API Key dari partner.</p>
                      {partnerSettings.secretConfigured && (
                        <label style={{ display: "inline-flex", width: "fit-content", alignItems: "center", gap: 8, marginTop: 2, cursor: "pointer", fontWeight: 500 }}>
                          <input type="checkbox" style={{ width: 18, height: 18, minHeight: 18, padding: 0, margin: 0, flexShrink: 0 }} checked={partnerSettings.clearSecret} onChange={(e) => setPartnerSettings({ ...partnerSettings, clearSecret: e.target.checked, secret: "" })} />
                          <span>Hapus HMAC secret</span>
                        </label>
                      )}
                    </div>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    <button className="btn btn-primary" type="submit" disabled={savingPartnerSettings || testingPartnerConnection}>{savingPartnerSettings ? "Menyimpan..." : "Simpan Konfigurasi Partner"}</button>
                    <button className="btn btn-outline" type="button" onClick={testPartnerConnection} disabled={savingPartnerSettings || testingPartnerConnection}>
                      {testingPartnerConnection ? "Mengecek..." : "Tes Ulang Koneksi"}
                    </button>
                  </div>
                  {partnerConnectionError && <p className="small" role="alert" style={{ color: "var(--danger)", marginBottom: 0 }}>{partnerConnectionError}</p>}
                  {partnerConnectionResults && (
                    <div className="card card-pad" role="status" style={{ marginTop: 12 }}>
                      <strong>Hasil tes koneksi konfigurasi tersimpan</strong>
                      {[
                        ["vouchers", "Generate voucher"],
                        ["transfers", "Transfer wallet"],
                      ].map(([key, label]) => {
                        const result = partnerConnectionResults[key];
                        const statusClass = result?.status === "connected" ? "status-paid" : result?.status === "reachable" ? "status-unpaid" : "status-cancelled";
                        const statusLabel = result?.status === "connected" ? "Terhubung" : result?.status === "reachable" ? "Terjangkau" : "Perlu diperiksa";
                        return (
                          <p key={key} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 4 }}>
                            <span className={`status-tag ${statusClass}`}>{statusLabel}</span>
                            <strong>{label}:</strong> {result?.message || "Hasil tes tidak tersedia."}
                          </p>
                        );
                      })}
                      <p className="small muted" style={{ marginBottom: 0 }}>Tes mengirim POST dengan payload kosong yang ditolak validasi sebelum transaksi dibuat. HTTP 400 “Validation failed” berarti autentikasi berhasil; error 401 menunjukkan API Key atau HMAC perlu diperiksa.</p>
                    </div>
                  )}
                </form>

                <div className="card card-pad">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                    <p className="muted" style={{ margin: 0 }}>Atur daftar hadiah penukaran poin loyalty untuk pengguna.</p>
                    <button
                      className="btn btn-primary"
                      onClick={() => setModal({ type: "createReward", data: { title: "", description: "", pointsCost: 10, active: true } })}
                    >
                      + Tambah Hadiah
                    </button>
                  </div>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead><tr><th>Hadiah</th><th>Deskripsi</th><th>Poin</th><th>Status</th><th>Aksi</th></tr></thead>
                      <tbody>
                        {rewards.map((rw) => (
                          <tr key={rw.id}>
                            <td><strong>{rw.title}</strong></td>
                            <td>{rw.description}</td>
                            <td>{rw.pointsCost} poin</td>
                            <td>{rw.active ? "Aktif" : "Nonaktif"}</td>
                            <td style={{ display: "flex", gap: 6 }}>
                              <button className="btn btn-outline" onClick={() => setModal({ type: "editReward", data: { ...rw } })}>Ubah</button>
                              <button
                                className="btn btn-ghost"
                                onClick={async () => {
                                  if (!window.confirm(`Hapus hadiah ${rw.title}?`)) return;
                                  try {
                                    await apiRequest(`/api/admin/loyalty/rewards/${rw.id}`, { method: "DELETE", area: "admin" });
                                    toast("Hadiah dihapus.");
                                    loadAll();
                                  } catch (e) {
                                    toast(e.message, "error");
                                  }
                                }}
                              >
                                Hapus
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {tab === "logs" && (
              <div className="card card-pad">
                <div className="table-wrap">
                  <table className="data-table">
                    <thead><tr><th>Waktu</th><th>Hasil</th><th>Pesanan</th><th>Alasan</th><th>Perangkat</th><th>Petugas</th></tr></thead>
                    <tbody>
                      {scanLogs.map((l) => (
                        <tr key={l.id || l.createdAt}>
                          <td>{new Date(l.created_at || l.createdAt).toLocaleString("id-ID")}</td>
                          <td>{l.result === "success" ? "Berhasil" : "Ditolak"}</td>
                          <td>{l.orderCode || "-"}</td>
                          <td>{l.reason || "-"}</td>
                          <td>{l.scannerId || "-"}</td>
                          <td>{l.officerEmail || "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {modal && (
        <AdminModal
          modal={modal}
          roles={roles}
          permCatalog={permCatalog}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            loadAll();
          }}
          toast={toast}
          ticketById={ticketById}
          getOrderTotal={getOrderTotal}
          catalogTickets={catalog.tickets || []}
        />
      )}
    </div>
  );
}

function AdminModal({ modal, roles, permCatalog, onClose, onSaved, toast, ticketById, getOrderTotal, catalogTickets = [] }) {
  const [form, setForm] = useState(modal.data);
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (modal.type === "createUser") {
        if ((form.password || "").length < 6) throw new Error("Kata sandi awal minimal 6 karakter.");
        await apiRequest("/api/admin/users", {
          method: "POST",
          body: { ...form, passwordHash: await sha256(form.password) },
          area: "admin",
        });
        toast("Akun baru dibuat.");
      } else if (modal.type === "editUser") {
        await apiRequest(`/api/admin/users/${form.id}`, {
          method: "PUT",
          body: { name: form.name, email: form.email, whatsapp: form.whatsapp, role: form.role, allowedZone: form.allowedZone || "" },
          area: "admin",
        });
        toast("User updated.");
      } else if (modal.type === "resetPass") {
        if ((form.password || "").length < 6) throw new Error("Kata sandi sementara minimal 6 karakter.");
        await apiRequest(`/api/admin/users/${form.id}/password`, {
          method: "PUT",
          body: { passwordHash: await sha256(form.password) },
          area: "admin",
        });
        toast("Kata sandi direset.");
      } else if (modal.type === "editOrder") {
        await apiRequest(`/api/admin/orders/${form.code}`, {
          method: "PUT",
          body: { status: form.status, date: form.date, buyer: form.buyer },
          area: "admin",
        });
        toast("Pesanan diperbarui.");
      } else if (modal.type === "createRole") {
        await apiRequest("/api/admin/roles", { method: "POST", body: form, area: "admin" });
        toast("Peran baru dibuat.");
      } else if (modal.type === "editRole") {
        await apiRequest(`/api/admin/roles/${form.name}`, {
          method: "PUT",
          body: { label: form.label, permissions: form.permissions },
          area: "admin",
        });
        toast("Peran diperbarui.");
      } else if (modal.type === "createReward") {
        await apiRequest("/api/admin/loyalty/rewards", {
          method: "POST",
          body: { title: form.title, description: form.description, pointsCost: Number(form.pointsCost) || 0, active: Boolean(form.active) },
          area: "admin",
        });
        toast("Hadiah loyalty ditambahkan.");
      } else if (modal.type === "editReward") {
        await apiRequest(`/api/admin/loyalty/rewards/${form.id}`, {
          method: "PUT",
          body: { title: form.title, description: form.description, pointsCost: Number(form.pointsCost) || 0, active: Boolean(form.active) },
          area: "admin",
        });
        toast("Hadiah loyalty diperbarui.");
      } else if (modal.type === "createAttraction") {
        await apiRequest("/api/admin/attractions", {
          method: "POST",
          body: {
            name: form.name,
            description: form.description,
            price: Number(form.price) || 0,
            category: form.category,
            unit: form.unit,
            image: form.image,
            images: form.images || (form.image ? [form.image] : []),
            includedItems: form.category === "paket" ? (form.includedItems || []) : [],
            loyaltyPoints: Number(form.loyaltyPoints) || 0,
            requiresSlot: Boolean(form.requiresSlot),
            defaultStock: Number(form.defaultStock) || 25,
          },
          area: "admin",
        });
        toast("Attraction / rental created.");
      } else if (modal.type === "editAttraction") {
        await apiRequest(`/api/admin/attractions/${form.id}`, {
          method: "PUT",
          body: {
            name: form.name,
            description: form.description,
            price: Number(form.price) || 0,
            image: form.image,
            images: form.images || (form.image ? [form.image] : []),
            includedItems: form.category === "paket" ? (form.includedItems || []) : [],
            category: form.category,
            unit: form.unit,
            loyaltyPoints: Number(form.loyaltyPoints) || 0,
          },
          area: "admin",
        });
        toast("Attraction updated.");
      }
      onSaved();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgb(14 58 38 / 0.45)", display: "grid", placeItems: "center", zIndex: 100, padding: 20 }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="dialog" style={{ position: "static", margin: 0, width: modal.type === "viewOrder" ? "min(860px, 100%)" : "min(500px, 100%)", maxHeight: "90vh", overflowY: "auto", background: "var(--white)", borderRadius: "var(--radius-md)", boxShadow: "var(--shadow-lg)" }}>
        <form className="dialog-inner" onSubmit={submit}>
          {(modal.type === "createUser" || modal.type === "editUser") && (
            <>
              <h2>{modal.type === "createUser" ? "Add User" : "Edit User"}</h2>
              <div className="field"><label>Name</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
              <div className="field"><label>Email</label><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></div>
              <div className="field"><label>WhatsApp</label><input value={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} /></div>
              <div className="field">
                <label>Role</label>
                <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                  {roles.filter((r) => r.name !== "user").map((r) => <option key={r.name} value={r.name}>{r.label}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Assigned Scanner Zone</label>
                <select value={form.allowedZone || ""} onChange={(e) => setForm({ ...form, allowedZone: e.target.value })}>
                  <option value="">All Zones (Unrestricted)</option>
                  <option value="tiket-masuk">Gate Entry (tiket-masuk)</option>
                  <option value="anjungan">Anjungan Daerah</option>
                  <option value="museum-indonesia">Museum Indonesia</option>
                  <option value="kereta-gantung">Kereta Gantung</option>
                  <option value="teater-keong-mas">Teater IMAX Keong Mas</option>
                  <option value="sepeda-biasa">Sepeda Kayuh</option>
                  <option value="sepeda-listrik">Sepeda Listrik</option>
                  <option value="bebek-bebekan">Perahu Bebek-Bebekan</option>
                </select>
              </div>
              {modal.type === "createUser" && (
                <div className="field"><label>Initial Password</label><input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></div>
              )}
            </>
          )}
          {modal.type === "resetPass" && (
            <>
              <h2>Reset Sandi {form.email}</h2>
              <div className="field"><label>Kata sandi sementara</label><input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></div>
            </>
          )}
          {modal.type === "viewOrder" && (
            <OrderTicketPreview order={form} ticketById={ticketById} getOrderTotal={getOrderTotal} />
          )}
          {(modal.type === "createRole" || modal.type === "editRole") && (
            <>
              <h2>{modal.type === "createRole" ? "Add Role" : `Edit Permissions: ${form.label}`}</h2>
              {modal.type === "createRole" && (
                <div className="field"><label>Role Code (lowercase &amp; hyphen)</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
              )}
              <div className="field"><label>Role Label</label><input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} required /></div>
              <div className="field">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <label style={{ margin: 0 }}>Permissions ({(form.permissions || []).length}/{permCatalog.length})</label>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ minHeight: "auto", padding: "4px 8px", fontSize: 13 }}
                    onClick={() => {
                      const allSelected = (form.permissions || []).length === permCatalog.length;
                      setForm({ ...form, permissions: allSelected ? [] : permCatalog.map((p) => p.key) });
                    }}
                  >
                    {(form.permissions || []).length === permCatalog.length ? "Clear All" : "Select All"}
                  </button>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 8, maxHeight: 280, overflowY: "auto", paddingRight: 4 }}>
                  {permCatalog.map((p) => {
                    const checked = (form.permissions || []).includes(p.key);
                    return (
                      <label
                        key={p.key}
                        style={{
                          display: "flex",
                          gap: 10,
                          alignItems: "center",
                          fontWeight: checked ? 600 : 400,
                          fontSize: 13,
                          padding: "10px 12px",
                          borderRadius: 8,
                          border: `1px solid ${checked ? "var(--green-700)" : "var(--line)"}`,
                          background: checked ? "var(--green-100)" : "var(--white)",
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          style={{ width: 17, height: 17, minHeight: "auto", margin: 0, flexShrink: 0, accentColor: "var(--green-900)" }}
                          checked={checked}
                          onChange={(e) => {
                            const cur = form.permissions || [];
                            setForm({
                              ...form,
                              permissions: e.target.checked ? [...cur, p.key] : cur.filter((x) => x !== p.key),
                            });
                          }}
                        />
                        <span>{p.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </>
          )}
          {(modal.type === "createReward" || modal.type === "editReward") && (
            <>
              <h2>{modal.type === "createReward" ? "Tambah Hadiah Loyalty" : "Ubah Hadiah Loyalty"}</h2>
              <div className="field"><label>Nama hadiah</label><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></div>
              <div className="field"><label>Deskripsi</label><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
              <div className="field"><label>Butuh poin</label><input type="number" min="1" value={form.pointsCost} onChange={(e) => setForm({ ...form, pointsCost: Number(e.target.value) })} required /></div>
              <label style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12 }}>
                <input type="checkbox" checked={Boolean(form.active)} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
                <span>Aktif (tampil ke pengguna)</span>
              </label>
            </>
          )}
          {(modal.type === "createAttraction" || modal.type === "editAttraction") && (
            <>
              <h2>{modal.type === "createAttraction" ? "Add Attraction / Rental" : `Edit: ${form.name}`}</h2>
              <div className="field"><label>Name</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
              <div className="field">
                <label>Category</label>
                <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                  <option value="wahana">Wahana / Attraction</option>
                  <option value="sewa">Rental / Play (Sewa)</option>
                  <option value="budaya">Culture / Museum</option>
                  <option value="paket">Paket Wahana</option>
                  <option value="wajib">Tiket Masuk</option>
                </select>
              </div>
              {form.category === "paket" && (() => {
                const selectable = catalogTickets.filter((t) => t.category !== "paket");
                const allSelected = selectable.length > 0 && selectable.every((t) => (form.includedItems || []).includes(t.id));
                return (
                <div className="field">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                    <label style={{ margin: 0 }}>Wahana / Tiket yang Termasuk dalam Paket ({(form.includedItems || []).length} dipilih)</label>
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ padding: "4px 10px", fontSize: 12 }}
                      onClick={() => setForm({ ...form, includedItems: allSelected ? [] : selectable.map((t) => t.id) })}
                    >
                      {allSelected ? "Batal Semua" : "Pilih Semua"}
                    </button>
                  </div>
                  <div style={{ maxHeight: 160, overflowY: "auto", border: "1px solid var(--line)", borderRadius: "var(--radius-sm)", padding: 10, display: "grid", gap: 6 }}>
                    {selectable.map((t) => {
                      const checked = (form.includedItems || []).includes(t.id);
                      return (
                        <label key={t.id} style={{ display: "flex", alignItems: "center", gap: 10, margin: 0, padding: "6px 8px", borderRadius: 6, background: checked ? "var(--green-100)" : "transparent", cursor: "pointer", fontWeight: 500, fontSize: 14 }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            style={{ width: 16, height: 16, minWidth: 16, margin: 0, flexShrink: 0, accentColor: "var(--green-700)" }}
                            onChange={(e) => {
                              const cur = form.includedItems || [];
                              const next = e.target.checked ? [...cur, t.id] : cur.filter((x) => x !== t.id);
                              setForm({ ...form, includedItems: next });
                            }}
                          />
                          <span>{t.name} <span className="small muted">({t.category === "wajib" ? "tiket masuk" : t.category})</span></span>
                        </label>
                      );
                    })}
                  </div>
                </div>
                );
              })()}
              <div className="field"><label>Price (IDR)</label><input type="number" min="1000" value={form.price} onChange={(e) => setForm({ ...form, price: Number(e.target.value) })} required /></div>
              <div className="field"><label>Unit (e.g. orang, unit / jam)</label><input value={form.unit || ""} onChange={(e) => setForm({ ...form, unit: e.target.value })} /></div>
              <div className="field">
                <label>Images (can select multiple)</label>
                <div style={{ display: "grid", gap: 10 }}>
                  <label className="btn btn-outline" style={{ cursor: "pointer", justifySelf: "start" }}>
                    + Choose Images from Gallery / Files
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      hidden
                      onChange={(e) => {
                        const files = Array.from(e.target.files || []);
                        files.forEach((file) => {
                          const reader = new FileReader();
                          reader.onload = () => {
                            const img = new Image();
                            img.onload = () => {
                              const maxW = 960;
                              const scale = img.width > maxW ? maxW / img.width : 1;
                              const canvas = document.createElement("canvas");
                              canvas.width = Math.round(img.width * scale);
                              canvas.height = Math.round(img.height * scale);
                              canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
                              const url = canvas.toDataURL("image/jpeg", 0.78);
                              setForm((prev) => {
                                const list = prev.images?.length ? [...prev.images] : prev.image ? [prev.image] : [];
                                const next = [...list, url];
                                return { ...prev, image: next[0], images: next };
                              });
                            };
                            img.src = reader.result;
                          };
                          reader.readAsDataURL(file);
                        });
                        e.target.value = "";
                      }}
                    />
                  </label>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {(form.images?.length ? form.images : form.image ? [form.image] : []).map((imgUrl, idx) => (
                      <div key={idx} style={{ position: "relative" }}>
                        <img
                          src={imgUrl.startsWith("http") || imgUrl.startsWith("/") || imgUrl.startsWith("data:") ? imgUrl : `/${imgUrl}`}
                          alt={`Preview ${idx + 1}`}
                          style={{ width: 72, height: 48, objectFit: "cover", borderRadius: 6, border: "1px solid var(--line)" }}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const list = form.images?.length ? [...form.images] : form.image ? [form.image] : [];
                            const next = list.filter((_, i) => i !== idx);
                            setForm((prev) => ({ ...prev, images: next, image: next[0] || "" }));
                          }}
                          style={{
                            position: "absolute",
                            top: -6,
                            right: -6,
                            width: 20,
                            height: 20,
                            borderRadius: "50%",
                            border: "none",
                            background: "var(--danger)",
                            color: "#fff",
                            fontSize: 12,
                            cursor: "pointer",
                            lineHeight: "20px",
                            padding: 0,
                          }}
                          title="Remove image"
                        >
                          &times;
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="field"><label>Description</label><input value={form.description || ""} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
              <div className="field"><label>Loyalty Points Earned per Ticket</label><input type="number" min="0" value={form.loyaltyPoints ?? 0} onChange={(e) => setForm({ ...form, loyaltyPoints: Number(e.target.value) })} required /></div>
              {modal.type === "createAttraction" && (
                <label style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12 }}>
                  <input type="checkbox" style={{ width: 18, height: 18, minHeight: "auto" }} checked={Boolean(form.requiresSlot)} onChange={(e) => setForm({ ...form, requiresSlot: e.target.checked })} />
                  <span>Requires Hourly Time Slot (Rental)</span>
                </label>
              )}
            </>
          )}
          {modal.type === "visitorOrders" && (
            <div>
              <h2>Visitor Details: {form.user?.name}</h2>
              <p className="small muted">
                Email: {form.user?.email} | WhatsApp: {form.user?.whatsapp}
              </p>
              {!(form.orders || []).length ? (
                <p className="muted">No orders found for this visitor.</p>
              ) : (
                <div className="table-wrap" style={{ maxHeight: 280, overflowY: "auto", marginBottom: 14 }}>
                  <table className="data-table">
                    <thead><tr><th>Code</th><th>Date</th><th>Status</th><th>Items</th></tr></thead>
                    <tbody>
                      {form.orders.map((o) => (
                        <tr key={o.code}>
                          <td><strong>{o.code}</strong></td>
                          <td>{o.date}</td>
                          <td>{o.status}</td>
                          <td>{(o.items || []).map((i) => `${i.qty}x ${i.id}${i.timeSlot ? ` (${i.timeSlot})` : ""}`).join(", ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
          <div className="dialog-actions">
            {modal.type !== "visitorOrders" && modal.type !== "viewOrder" && (
              <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? "Saving..." : "Save"}</button>
            )}
            <button className="btn btn-outline" type="button" onClick={onClose}>Close</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function OrderTicketPreview({ order, ticketById, getOrderTotal }) {
  const [qrSrc, setQrSrc] = useState("");
  const ticketCode = order.ticket?.scanCode || order.ticket?.id || order.code;
  useEffect(() => {
    let active = true;
    qrImageDataURL(ticketCode).then((url) => {
      if (active && url) setQrSrc(url);
    });
    return () => { active = false; };
  }, [ticketCode]);

  const itemsText = (order.items || [])
    .map((it) => `${it.qty} x ${ticketById?.(it.id)?.name || it.id}${it.timeSlot ? ` (${it.timeSlot})` : ""}`)
    .join(" dan ");

  return (
    <article className="card ticket-sheet" style={{ margin: 0, boxShadow: "none", border: "1px solid var(--line)" }}>
      <div className="ticket-sheet-head">
        <div>
          <strong>TMII Tiket</strong>
          <p style={{ margin: "4px 0 0" }}>Kode pesanan <strong>{order.code}</strong></p>
        </div>
      </div>
      <div className="ticket-sheet-body">
        <div>
          <h2 style={{ marginBottom: 14 }}>{itemsText}</h2>
          <dl className="ticket-details">
            <div><dt>Tanggal kunjungan</dt><dd>{formatVisitDate(order.date)}</dd></div>
            <div><dt>Jumlah pengunjung</dt><dd>{visitorsText(order)}</dd></div>
            <div><dt>Nama pemesan</dt><dd>{order.buyer?.name || "-"}</dd></div>
            <div><dt>Nomor WhatsApp</dt><dd>{order.buyer?.whatsapp || "-"}</dd></div>
            <div><dt>Email</dt><dd>{order.buyer?.email || "-"}</dd></div>
            <div><dt>Status email</dt><dd>{order.emailStatus || "-"}</dd></div>
            <div><dt>Kode Tiket</dt><dd>{order.ticket?.scanCode || order.ticket?.id || order.code}</dd></div>
            <div><dt>Total bayar</dt><dd>{formatIDR(getOrderTotal ? getOrderTotal(order) : 0)}</dd></div>
          </dl>
        </div>
        <div className="qr-box">
          {qrSrc ? (
            <img src={qrSrc} alt={`Kode QR untuk pesanan ${order.code}`} style={{ width: 220, height: 220, margin: "0 auto" }} />
          ) : (
            <p className="muted">Membuat QR...</p>
          )}
        </div>
      </div>
    </article>
  );
}
