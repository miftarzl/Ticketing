import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { formatIDR, visitorsText } from "../lib/api";

const CATEGORY_LABELS = {
  paket: "Paket",
  wajib: "Tiket wajib",
  budaya: "Budaya",
  wahana: "Wahana",
  sewa: "Sewa & Permainan",
};

export function TicketsPage() {
  const { catalog, catalogLoaded, cart, cartEntries, cartSubtotal, addTicket, removeTicket } = useApp();

  const qtyOf = (id) => cartEntries.find((e) => e.ticket.id === id)?.qty || 0;
  const tickets = catalog.tickets;
  const flagship = tickets.find((t) => t.layout === "flagship");
  const large = tickets.filter((t) => ["large", "side"].includes(t.layout));
  const rows = tickets.filter((t) => t.layout === "row");

  const assetSrc = (img) => (img?.startsWith("/") || img?.startsWith("data:") || img?.startsWith("http") ? img : `/${img}`);

  return (
    <div className="container">
      <div className="page-head">
        <h1>Tiket</h1>
        <p>
          <span className="example-note">Harga contoh untuk mockup, bukan harga resmi TMII.</span>
        </p>
      </div>

      {!catalogLoaded ? (
        <div className="card card-pad">
          <p className="muted">Memuat katalog tiket dari server Go...</p>
        </div>
      ) : (
        <>
          <p className="muted catalog-note">
            {visitorsText(cart)}. Tiket per orang berlaku untuk semua pengunjung di rombonganmu, jadi harganya dihitung per pengunjung; jumlah pengunjung dan tanggal kunjungan diatur di halaman pemesanan. Paket Paspor Keluarga berisi semua tiket, jadi tidak bisa dicampur tiket lain.
          </p>

          {flagship && (
            <article className="ticket-flagship cat-kunyit">
              <img
                className="flagship-img"
                src={assetSrc(flagship.image)}
                alt={flagship.imageAlt}
                width={flagship.width}
                height={flagship.height}
                loading="lazy"
              />
              <div>
                <span className="cat-chip">Paket</span>
                <h2>{flagship.name}</h2>
                <p>{flagship.description}</p>
                {qtyOf(flagship.id) > 0 ? (
                  <button className="btn btn-light" type="button" onClick={() => removeTicket(flagship.id)}>
                    Hapus dari pesanan
                  </button>
                ) : (
                  <button className="btn btn-accent" type="button" onClick={() => addTicket(flagship.id)}>
                    Tambah paket ini
                  </button>
                )}
              </div>
              <div className="flagship-side">
                <p className="price">{formatIDR(flagship.price)}</p>
                <p>per {flagship.unit}</p>
              </div>
            </article>
          )}

          <div className="ticket-grid">
            {large.map((ticket) => {
              const selected = qtyOf(ticket.id) > 0;
              return (
                <article
                  key={ticket.id}
                  className={`card ticket-card cat-${ticket.color || "daun"} ${ticket.layout === "side" ? "sand" : ""}`}
                >
                  <img
                    className="ticket-img"
                    src={assetSrc(ticket.image)}
                    alt={ticket.imageAlt}
                    width={ticket.width}
                    height={ticket.height}
                    loading="lazy"
                  />
                  <span className="cat-chip">{CATEGORY_LABELS[ticket.category] || "Tiket"}</span>
                  <h3>{ticket.name}</h3>
                  <p>{ticket.description}</p>
                  <div className="card-foot">
                    <span className="price">
                      {formatIDR(ticket.price)} <span className="small muted">per {ticket.unit}</span>
                    </span>
                    {selected ? (
                      <button className="btn btn-outline" type="button" onClick={() => removeTicket(ticket.id)}>
                        Hapus dari pesanan
                      </button>
                    ) : (
                      <button className="btn btn-primary" type="button" onClick={() => addTicket(ticket.id)}>
                        Tambah tiket ini
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          <div className="ticket-rows">
            {rows.map((ticket) => {
              const selected = qtyOf(ticket.id) > 0;
              return (
                <article key={ticket.id} className={`card ticket-row cat-${ticket.color || "daun"}`}>
                  <img
                    className="ticket-thumb"
                    src={assetSrc(ticket.image)}
                    alt={ticket.imageAlt}
                    width={ticket.width}
                    height={ticket.height}
                    loading="lazy"
                  />
                  <div>
                    <span className="cat-chip">{CATEGORY_LABELS[ticket.category] || "Tiket"}</span>
                    <h3>{ticket.name}</h3>
                    <p>{ticket.description}</p>
                  </div>
                  <span className="price">
                    {formatIDR(ticket.price)} <span className="small muted">per {ticket.unit}</span>
                  </span>
                  {selected ? (
                    <button className="btn btn-outline" type="button" onClick={() => removeTicket(ticket.id)}>
                      Hapus dari pesanan
                    </button>
                  ) : (
                    <button className="btn btn-primary" type="button" onClick={() => addTicket(ticket.id)}>
                      Tambah tiket ini
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}

      {cartEntries.length > 0 && (
        <div className="cart-dock" role="region" aria-label="Ringkasan pesanan">
          <div>
            <strong>{cartEntries.length} jenis tiket dipilih</strong>
            <span>Total sementara {formatIDR(cartSubtotal)}, belum termasuk biaya layanan.</span>
          </div>
          <Link className="btn btn-accent" to="/booking">
            Lanjut ke data pemesanan
          </Link>
        </div>
      )}
    </div>
  );
}
