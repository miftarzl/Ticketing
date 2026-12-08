import { Link, useParams } from "react-router-dom";
import { useApp } from "../context/AppContext";

export function wahanaSlug(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function WahanaDetailPage() {
  const { slug } = useParams();
  const { catalog, catalogLoaded } = useApp();
  const assetSrc = (img) => (img?.startsWith("/") || img?.startsWith("data:") || img?.startsWith("http") ? img : `/${img}`);

  if (!catalogLoaded) {
    return (
      <div className="container">
        <div className="card card-pad">
          <p className="muted">Memuat detail wahana...</p>
        </div>
      </div>
    );
  }

  const w = catalog.wahana.find((item) => wahanaSlug(item.name) === slug);

  if (!w) {
    return (
      <div className="container">
        <div className="card empty-state">
          <h1>Wahana tidak ditemukan</h1>
          <p>Wahana yang kamu cari tidak tersedia.</p>
          <Link className="btn btn-primary" to="/attractions">
            Kembali ke daftar wahana
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <div style={{ marginBottom: 16 }}>
        <Link className="btn btn-ghost" to="/attractions">
          &larr; Kembali ke daftar wahana
        </Link>
      </div>

      <article className={`card cat-${w.color}`} style={{ overflow: "hidden" }}>
        <img
          src={assetSrc(w.image)}
          alt={w.name}
          width={w.width}
          height={w.height}
          style={{ width: "100%", maxHeight: 460, objectFit: "cover", display: "block" }}
        />
        <div className="card-pad">
          <span className="cat-chip">{w.label}</span>
          <h1 style={{ marginTop: 10, marginBottom: 12 }}>{w.name}</h1>
          <p style={{ fontSize: 16, lineHeight: 1.7, color: "var(--body)" }}>{w.detail}</p>
          <div style={{ display: "flex", gap: 12, marginTop: 24, flexWrap: "wrap" }}>
            {w.ticketId && (
              <Link className="btn btn-primary" to="/tickets">
                Lihat tiketnya
              </Link>
            )}
            <Link className="btn btn-outline" to="/attractions">
              Lihat wahana lain
            </Link>
          </div>
        </div>
      </article>
    </div>
  );
}
