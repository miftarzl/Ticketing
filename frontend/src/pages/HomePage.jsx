import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";

const PROVINCES = [
  "Aceh", "Sumatera Utara", "Sumatera Barat", "Riau", "Kepulauan Riau",
  "Jambi", "Sumatera Selatan", "Kepulauan Bangka Belitung", "Bengkulu",
  "Lampung", "Banten", "DKI Jakarta", "Jawa Barat", "Jawa Tengah",
  "DI Yogyakarta", "Jawa Timur", "Bali", "Nusa Tenggara Barat",
  "Nusa Tenggara Timur", "Kalimantan Barat", "Kalimantan Tengah",
  "Kalimantan Selatan", "Kalimantan Timur", "Kalimantan Utara",
  "Sulawesi Utara", "Gorontalo", "Sulawesi Tengah", "Sulawesi Barat",
  "Sulawesi Selatan", "Sulawesi Tenggara", "Maluku", "Maluku Utara",
  "Papua Barat", "Papua Barat Daya", "Papua", "Papua Tengah",
  "Papua Pegunungan", "Papua Selatan",
];

export function HomePage() {
  const { cart, updateCart, config } = useApp();
  const [category, setCategory] = useState(cart.category || "semua");
  const navigate = useNavigate();
  const { hash } = useLocation();

  useEffect(() => {
    if (!hash) return;
    const el = document.getElementById(hash.slice(1));
    if (el) el.scrollIntoView({ behavior: "smooth" });
  }, [hash]);

  const coords = config.coordinates || { lat: -6.30167, lng: 106.89667 };

  const handleSearch = (e) => {
    e.preventDefault();
    updateCart({ category });
    navigate("/tickets");
  };

  return (
    <>
      <section className="hero" id="beranda">
        <div className="hero-inner">
          <div className="hero-copy">
            <h1>
              Keliling Indonesia dalam <span className="accent">satu hari</span>.
            </h1>
            <p>
              Satu pesanan untuk tiket masuk, anjungan, museum, dan wahana. Kamu memilih tanggalnya, kami siapkan e-tiketnya, kamu masuk dengan scan QR di gerbang.
            </p>
            <div className="hero-actions">
              <Link className="btn btn-accent" to="/tickets">
                Pesan tiket masuk
              </Link>
              <Link className="hero-link" to="/tickets">
                Lihat paket keluarga
              </Link>
            </div>
          </div>
          <p className="hero-caption">Danau Archipelago, miniatur kepulauan Indonesia di tengah kawasan TMII.</p>
        </div>
      </section>

      <div className="province-ribbon" aria-label="Provinsi-provinsi yang anjungannya ada di TMII">
        <div className="ribbon-track" aria-hidden="true">
          {[...PROVINCES, ...PROVINCES].map((name, idx) => (
            <span key={`${name}-${idx}`}>{name}</span>
          ))}
        </div>
      </div>

      <div className="container">
        <form className="card booking-bar" onSubmit={handleSearch} aria-label="Cari tiket">
          <div className="field">
            <label htmlFor="ticket-category">Yang dicari</label>
            <select
              id="ticket-category"
              name="category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="semua">Semua tiket</option>
              <option value="paket">Paket keluarga</option>
              <option value="budaya">Budaya dan museum</option>
              <option value="wahana">Wahana</option>
            </select>
          </div>
          <button className="btn btn-primary" type="submit">
            Cari tiket
          </button>
        </form>

        <section className="section" aria-labelledby="steps-title">
          <div className="section-head">
            <h2 id="steps-title">Cara pesan</h2>
          </div>
          <div className="steps">
            <article className="step">
              <div className="step-number" aria-hidden="true">1</div>
              <h3>Pilih tiket dan tanggal</h3>
              <p>Kamu tentukan sendiri wahana mana yang mau dimasukkan.</p>
            </article>
            <article className="step">
              <div className="step-number" aria-hidden="true">2</div>
              <h3>Isi data pemesan</h3>
              <p>Cukup nama, nomor WhatsApp, dan email. Tidak perlu buat akun.</p>
            </article>
            <article className="step">
              <div className="step-number" aria-hidden="true">3</div>
              <h3>Bayar</h3>
              <p>QRIS, dompet digital, atau transfer bank.</p>
            </article>
            <article className="step">
              <div className="step-number" aria-hidden="true">4</div>
              <h3>Scan di gerbang</h3>
              <p>E-tiket berisi QR dikirim ke email kamu.</p>
            </article>
          </div>
        </section>

        <section className="section" aria-labelledby="routes-title">
          <div className="section-head">
            <h2 id="routes-title">Rute Kunjungan</h2>
            <p>Tiga usulan urutan keliling kawasan. Pilih yang cocok dengan waktu dan rombonganmu.</p>
          </div>
          <div className="facility-grid">
            <article className="card facility route route-keluarga">
              <img className="route-img" src="/assets/istana-anak.jpg" alt="Istana Anak-Anak Indonesia di TMII" loading="lazy" />
              <div className="route-body">
                <h3>Rute Keluarga</h3>
                <span className="route-time">Setengah hari</span>
                <ol className="route-stops">
                  <li>Istana Anak-Anak Indonesia</li>
                  <li>Taman Burung</li>
                  <li>Kereta Gantung</li>
                  <li>Danau Archipelago</li>
                </ol>
                <p>Anak-anak main dan lihat burung dulu, ditutup naik kereta gantung di atas danau.</p>
                <Link className="route-link" to="/attractions">Lihat wahananya</Link>
              </div>
            </article>
            <article className="card facility route route-budaya">
              <img className="route-img" src="/assets/anjungan-tongkonan.jpg" alt="Deretan rumah Tongkonan di Anjungan Daerah TMII" loading="lazy" />
              <div className="route-body">
                <h3>Rute Budaya</h3>
                <span className="route-time">Seharian</span>
                <ol className="route-stops">
                  <li>Anjungan Daerah</li>
                  <li>Museum Indonesia</li>
                  <li>Teater IMAX Keong Mas</li>
                  <li>Danau Archipelago</li>
                </ol>
                <p>Keliling rumah adat dan museum, nonton film di Keong Mas, lalu rehat di tepi danau.</p>
                <Link className="route-link" to="/attractions">Lihat wahananya</Link>
              </div>
            </article>
            <article className="card facility route route-santai">
              <img className="route-img" src="/assets/kereta-gantung.jpg" alt="Kereta gantung melintas di atas kawasan TMII" loading="lazy" />
              <div className="route-body">
                <h3>Rute Santai</h3>
                <span className="route-time">Sore hari</span>
                <ol className="route-stops">
                  <li>Taman Burung</li>
                  <li>Kereta Gantung</li>
                  <li>Danau Archipelago</li>
                </ol>
                <p>Datang sore saat lebih sejuk, naik kereta gantung, lalu duduk santai di tepi danau.</p>
                <Link className="route-link" to="/attractions">Lihat wahananya</Link>
              </div>
            </article>
          </div>
          <figure className="route-map">
            <a href="/assets/peta-kawasan.jpg" target="_blank" rel="noopener noreferrer">
              <img src="/assets/peta-kawasan.jpg" alt="Peta kawasan Taman Mini Indonesia Indah" loading="lazy" />
            </a>
            <figcaption>Peta kawasan TMII. Klik peta untuk melihat ukuran penuh.</figcaption>
          </figure>
        </section>

        <section className="section" id="fasilitas" aria-labelledby="facilities-title">
          <div className="section-head">
            <span className="kicker">Fasilitas</span>
            <h2 id="facilities-title">Fasilitas</h2>
            <p>Yang tersedia di dalam kawasan untuk menemani kunjungan kamu.</p>
          </div>
          <div className="facility-grid">
            <article className="card facility facility-photo">
              <img className="facility-img" src="/assets/parkir.jpg" alt="Area parkir di TMII" loading="lazy" />
              <div className="facility-body"><h3>Area parkir</h3><p>Tersedia untuk motor, mobil, dan bus rombongan sekolah.</p></div>
            </article>
            <article className="card facility facility-photo">
              <img className="facility-img" src="/assets/masjid.jpg" alt="Masjid Pangeran Diponegoro di TMII" loading="lazy" />
              <div className="facility-body"><h3>Mushola</h3><p>Ada di area anjungan dan titik utama kawasan.</p></div>
            </article>
            <article className="card facility facility-photo">
              <img className="facility-img" src="/assets/restoran.jpg" alt="Restoran Caping Gunung di TMII" loading="lazy" />
              <div className="facility-body"><h3>Tempat makan</h3><p>Restoran, kafe, dan pedagang makanan di dalam kawasan.</p></div>
            </article>
            <article className="card facility facility-photo">
              <img className="facility-img" src="/assets/kereta-keliling.jpg" alt="Kereta wisata keliling di TMII" loading="lazy" />
              <div className="facility-body"><h3>Transportasi keliling</h3><p>Angkutan keliling listrik, kereta gantung, dan penyewaan sepeda.</p></div>
            </article>
            <article className="card facility facility-photo">
              <img className="facility-img" src="/assets/pusat-informasi.jpg" alt="Gedung TMII Information Center" loading="lazy" />
              <div className="facility-body"><h3>Pusat informasi</h3><p>Petugas informasi di dekat gerbang masuk.</p></div>
            </article>
            <article className="card facility facility-photo">
              <img className="facility-img" src="/assets/area-istirahat.jpg" alt="Pendopo Soko Tujuh" loading="lazy" />
              <div className="facility-body"><h3>Area istirahat</h3><p>Taman dan bangku untuk duduk santai dan piknik keluarga.</p></div>
            </article>
          </div>
        </section>

        <section className="section" id="lokasi" aria-labelledby="location-title">
          <div className="section-head">
            <span className="kicker">Lokasi</span>
            <h2 id="location-title">Lokasi</h2>
            <p>Penanda peta berada di kawasan Taman Mini Indonesia Indah, Jakarta Timur.</p>
          </div>
          <div className="map-frame">
            <iframe
              title="Peta lokasi Taman Mini Indonesia Indah"
              src={`https://www.google.com/maps?q=${coords.lat},${coords.lng}&z=15&output=embed`}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
            <div className="map-bar">
              <div>
                <strong>Taman Mini Indonesia Indah</strong>
                <span>Ceger, Cipayung, Kota Jakarta Timur</span>
              </div>
              <a
                className="btn btn-primary"
                href={`https://www.google.com/maps/search/?api=1&query=${coords.lat},${coords.lng}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Buka di Google Maps
              </a>
            </div>
          </div>
        </section>

        <section className="section" id="partner" aria-labelledby="partner-title">
          <div className="section-head">
            <span className="kicker">Partner</span>
            <h2 id="partner-title">Partner pembayaran</h2>
            <p>Pembayaran di situs ini diproses melalui Midtrans. Metode yang tersedia lewat gerbang pembayaran itu antara lain:</p>
          </div>
          <div className="partner-grid">
            <div className="partner-item"><img className="partner-logo" src="/assets/pay/midtrans.png" alt="Logo Midtrans" loading="lazy" /></div>
            <div className="partner-item"><img className="partner-logo" src="/assets/pay/qris.png" alt="Logo QRIS" loading="lazy" /></div>
            <div className="partner-item"><img className="partner-logo" src="/assets/pay/gopay.png" alt="Logo GoPay" loading="lazy" /></div>
            <div className="partner-item"><img className="partner-logo" src="/assets/pay/ovo.png" alt="Logo OVO" loading="lazy" /></div>
            <div className="partner-item"><img className="partner-logo" src="/assets/pay/dana.png" alt="Logo DANA" loading="lazy" /></div>
            <div className="partner-item"><img className="partner-logo" src="/assets/pay/shopeepay.png" alt="Logo ShopeePay" loading="lazy" /></div>
            <div className="partner-item"><img className="partner-logo" src="/assets/pay/bca.jpg" alt="Logo BCA" loading="lazy" /></div>
            <div className="partner-item"><img className="partner-logo" src="/assets/pay/mandiri.png" alt="Logo Mandiri" loading="lazy" /></div>
            <div className="partner-item"><img className="partner-logo" src="/assets/pay/bri.png" alt="Logo BRI" loading="lazy" /></div>
            <div className="partner-item"><img className="partner-logo" src="/assets/pay/bni.png" alt="Logo BNI" loading="lazy" /></div>
          </div>
        </section>

        <section className="section" id="kontak" aria-labelledby="contact-title">
          <div className="section-head">
            <span className="kicker">Kontak</span>
            <h2 id="contact-title">Kontak</h2>
            <p>Hubungi kami sebelum atau sesudah kunjungan.</p>
          </div>
          <div className="card card-pad">
            <dl className="contact-grid">
              <div><dt>Alamat</dt><dd>Taman Mini Indonesia Indah, Ceger, Cipayung, Kota Jakarta Timur</dd></div>
              <div><dt>Situs resmi</dt><dd><a href="https://www.tamanmini.com" target="_blank" rel="noopener noreferrer">www.tamanmini.com</a></dd></div>
              <div><dt>Tanya soal pesanan</dt><dd>Sebutkan kode pesanan kamu, contoh TMII-2026-0000, supaya cepat dicari.</dd></div>
              <div><dt>Cek pesanan sendiri</dt><dd><Link to="/check-order">Buka halaman Cek Pesanan</Link></dd></div>
            </dl>
          </div>
        </section>
      </div>
    </>
  );
}
