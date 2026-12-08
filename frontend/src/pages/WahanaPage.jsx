import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { wahanaSlug } from "./WahanaDetailPage";

export function WahanaPage() {
  const { catalog, catalogLoaded } = useApp();
  const navigate = useNavigate();

  const assetSrc = (img) => (img?.startsWith("/") || img?.startsWith("data:") || img?.startsWith("http") ? img : `/${img}`);

  return (
    <div className="container">
      <div className="page-head">
        <h1>Wahana dan atraksi</h1>
        <p>Yang bisa kamu naiki dan kunjungi di dalam kawasan. Klik kartu wahana untuk melihat foto besar dan penjelasannya.</p>
      </div>

      {!catalogLoaded ? (
        <div className="card card-pad">
          <p className="muted">Memuat daftar wahana dari server Go...</p>
        </div>
      ) : (
        <div className="wahana-grid">
          {catalog.wahana.map((w) => {
            const target = `/attractions/${wahanaSlug(w.name)}`;
            return (
              <article
                key={w.name}
                className={`card wahana-card cat-${w.color}`}
                tabIndex={0}
                role="link"
                aria-label={`Lihat foto dan penjelasan ${w.name}`}
                onClick={() => navigate(target)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    navigate(target);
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
            );
          })}
        </div>
      )}
    </div>
  );
}
