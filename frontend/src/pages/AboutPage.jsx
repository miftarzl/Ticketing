import { Link } from "react-router-dom";

export function AboutPage() {
  return (
    <div className="container">
      <div className="page-head">
        <h1>Tentang TMII</h1>
      </div>
      <div className="about-grid">
        <div>
          <p>
            Taman Mini Indonesia Indah adalah taman wisata budaya di Jakarta Timur. Di satu kawasan, kamu bisa melihat rumah adat, pakaian daerah, dan kesenian dari berbagai provinsi di Indonesia, lalu lanjut ke museum, taman, dan wahana keluarga tanpa pindah tempat.
          </p>
          <p>
            TMII diresmikan pada tahun 1975 dan sejak itu menjadi tempat belajar budaya Indonesia tanpa harus keliling negeri: cukup datang ke satu kawasan, lalu berjalan dari satu anjungan daerah ke anjungan berikutnya.
          </p>
          <p>
            Tempat ini cocok untuk liburan keluarga, wisata sekolah, dan kunjungan pertama ke Jakarta. Halaman tiket ini dibuat supaya urusan masuknya gampang: pesan dari rumah, bayar, lalu scan di gerbang.
          </p>
          <p>
            <Link className="btn btn-accent" to="/tickets">
              Lihat tiket
            </Link>
          </p>
        </div>
        <figure className="about-photo">
          <img src="/assets/tentang-utama.jpg" alt="Kawasan anjungan TMII dilihat dari atas" />
          <figcaption>
            Kawasan anjungan dilihat dari atas: rumah adat di tepi danau, dengan jalur kereta keliling melintas di sampingnya.
          </figcaption>
        </figure>
      </div>
      <section className="about-highlights">
        <h2>Yang bisa kamu lihat di dalam</h2>
        <div className="about-cards">
          <article className="about-card">
            <img src="/assets/anjungan-tongkonan.jpg" alt="Deretan rumah Tongkonan di Anjungan Sulawesi Selatan TMII" />
            <div className="about-card-body">
              <h3>Anjungan Daerah</h3>
              <p>Rumah adat dari berbagai provinsi, masing-masing memajang pakaian, alat musik, dan kerajinan daerahnya.</p>
              <Link to="/attractions">Lihat wahananya</Link>
            </div>
          </article>
          <article className="about-card">
            <img src="/assets/danau-archipelago.jpg" alt="Danau Archipelago dengan miniatur kepulauan Indonesia" />
            <div className="about-card-body">
              <h3>Danau Archipelago</h3>
              <p>Danau di tengah kawasan dengan miniatur kepulauan Indonesia, paling enak dilihat dari kereta gantung.</p>
              <Link to="/attractions">Lihat wahananya</Link>
            </div>
          </article>
          <article className="about-card">
            <img src="/assets/kereta-gantung.jpg" alt="Kabin kereta gantung melintasi kawasan TMII" />
            <div className="about-card-body">
              <h3>Kereta Gantung</h3>
              <p>Kabin gantung yang melintasi kawasan; dari atas terlihat danau dan deretan anjungan di bawahnya.</p>
              <Link to="/tickets">Lihat tiketnya</Link>
            </div>
          </article>
        </div>
      </section>
    </div>
  );
}
