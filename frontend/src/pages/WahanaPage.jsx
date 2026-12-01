import { useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";

export function WahanaPage() {
  const { catalog, catalogLoaded } = useApp();
  const [selected, setSelected] = useState(null);

  const assetSrc = (img) => (img?.startsWith("/") ? img : `/${img}`);

  return (
    <div className="container">
      <div className="page-head">
        <h1>Wahana dan atraksi</h1>
        <p>Yang bisa kamu naiki dan kunjungi di dalam kawasan. Klik foto wahana untuk melihat foto besar dan penjelasannya.</p>
      </div>

      {!catalogLoaded ? (
        <div className="card card-pad">
          <p className="muted">Memuat daftar wahana dari server Go...</p>
        </div>
      ) : (
        <div className="wahana-grid">
          {catalog.wahana.map((w) => (
            <article
              key={w.name}
              className={`card wahana-card cat-${w.color}`}
              tabIndex={0}
              role="button"
              aria-label={`Lihat foto dan penjelasan ${w.name}`}
              onClick={() => setSelected(w)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelected(w);
                }
              }}
            >
              <img src={assetSrc(w.image)} alt={w.name} width={w.width} height={w.height} loading="lazy" />
              <div className="wahana-body">
                <span className="cat-chip">{w.label}</span>
                <h3>{w.name}</h3>
                <p>{w.text}</p>
                <span className="wahana-open-label">Lihat foto dan penjelasan</span>
              </div>
            </article>
          ))}
        </div>
      )}

      {selected && (
        <div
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
            if (e.target === e.currentTarget) setSelected(null);
          }}
        >
          <div className={`dialog wahana-dialog cat-${selected.color}`} style={{ position: "static", margin: 0 }}>
            <img className="wahana-dialog-img" src={assetSrc(selected.image)} alt={selected.name} />
            <div className="dialog-inner wahana-dialog-body">
              <span className="cat-chip">{selected.label}</span>
              <h2>{selected.name}</h2>
              <p>{selected.detail}</p>
              <div className="dialog-actions">
                {selected.ticketId && (
                  <Link className="btn btn-primary" to="/tiket">
                    Lihat tiketnya
                  </Link>
                )}
                <button className="btn btn-ghost" type="button" onClick={() => setSelected(null)}>
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
