import { getCart, setCart } from "../store.js";
import { qs } from "../utils.js";

const cart = getCart();
const category = qs("#ticket-category");
if (category) category.value = cart.category || "semua";

qs("#booking-search")?.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  setCart({
    category: String(data.get("category") || "semua"),
  });
  window.location.href = "tiket.html";
});

// Pita nama provinsi: menunjukkan luasnya budaya yang dirangkum TMII,
// bergerak pelan dan berhenti saat diarahkan kursor.
const heroSection = qs(".hero");
if (heroSection) {
  const provinces = [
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
  const track = provinces.map((name) => `<span>${name}</span>`).join("");
  const ribbon = document.createElement("div");
  ribbon.className = "province-ribbon";
  ribbon.setAttribute("aria-label", "Provinsi-provinsi yang anjungannya ada di TMII");
  ribbon.innerHTML = `<div class="ribbon-track" aria-hidden="true">${track}${track}</div>`;
  heroSection.after(ribbon);
}

// Penampil peta kawasan layar penuh: klik peta untuk membuka, lalu
// perbesar (tombol, roda mouse, klik dua kali) dan seret untuk
// menggeser (permintaan Din 26 Nov 15:44).
const mapViewer = qs("#map-viewer");
if (mapViewer) {
  const stage = qs("#map-viewer-stage");
  const mapImg = qs("#map-viewer-img");
  const level = qs("#map-zoom-level");
  let scale = 1, tx = 0, ty = 0, drag = null;
  const apply = () => {
    mapImg.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    level.textContent = `${Math.round(scale * 100)}%`;
  };
  const setScale = (next) => {
    scale = Math.min(4, Math.max(1, next));
    if (scale === 1) { tx = 0; ty = 0; }
    apply();
  };
  const openViewer = () => {
    mapViewer.hidden = false;
    document.body.style.overflow = "hidden";
    setScale(1);
    qs("#map-viewer-close")?.focus();
  };
  const closeViewer = () => {
    mapViewer.hidden = true;
    document.body.style.overflow = "";
    qs("#route-map-open")?.focus();
  };
  qs("#route-map-open")?.addEventListener("click", openViewer);
  qs("#map-viewer-close")?.addEventListener("click", closeViewer);
  qs("#map-zoom-in")?.addEventListener("click", () => setScale(scale + 0.25));
  qs("#map-zoom-out")?.addEventListener("click", () => setScale(scale - 0.25));
  stage.addEventListener("wheel", (event) => {
    event.preventDefault();
    setScale(scale + (event.deltaY < 0 ? 0.15 : -0.15));
  }, { passive: false });
  stage.addEventListener("pointerdown", (event) => {
    if (scale <= 1) return;
    drag = { x: event.clientX - tx, y: event.clientY - ty };
    stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener("pointermove", (event) => {
    if (!drag) return;
    tx = event.clientX - drag.x;
    ty = event.clientY - drag.y;
    apply();
  });
  stage.addEventListener("pointerup", () => { drag = null; });
  stage.addEventListener("pointercancel", () => { drag = null; });
  stage.addEventListener("dblclick", () => setScale(scale > 1 ? 1 : 2));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !mapViewer.hidden) closeViewer();
  });
}
