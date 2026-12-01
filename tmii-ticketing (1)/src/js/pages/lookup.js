import { orderCard } from "../components.js";
import { api, rememberGuestContact } from "../store.js";
import { escapeHTML, setFieldError, toast, validateEmail } from "../utils.js";

// Cek Pesanan untuk tamu: cukup email yang dipakai saat memesan. Server
// mengirim kode OTP 6 digit ke email itu (berlaku 10 menit, sekali pakai);
// sesudah kode benar, seluruh riwayat pesanan email itu tampil di sini.
export function renderLookup() {
  return `
  <div class="container">
    <div class="page-head">
      <h1>Cek Pesanan</h1>
      <p>Masukkan email yang dipakai saat memesan. Kami kirim kode OTP ke email itu, lalu riwayat pesananmu tampil di sini.</p>
    </div>
    <div class="two-column">
      <form class="card card-pad" id="lookup-form" novalidate>
        <div id="otp-step-email">
          <div class="field">
            <label for="lookup-email">Email pemesan</label>
            <input id="lookup-email" name="email" type="email" placeholder="nama@email.com" autocomplete="email" required>
          </div>
          <button class="btn btn-primary" type="submit">Kirim kode OTP</button>
        </div>
        <div id="otp-step-code" hidden>
          <p class="muted">Kode OTP sudah dikirim ke <strong id="otp-email-label"></strong>. Kode berlaku 10 menit.</p>
          <div class="field">
            <label for="lookup-code">Kode OTP</label>
            <input id="lookup-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6 digit dari email" required>
          </div>
          <button class="btn btn-primary" type="submit">Lihat riwayat pesanan</button>
          <p>
            <button class="btn btn-ghost" type="button" id="otp-resend">Kirim ulang kode</button>
            <button class="btn btn-ghost" type="button" id="otp-change-email">Ganti email</button>
          </p>
        </div>
      </form>
      <section id="lookup-result" aria-live="polite">
        <div class="card empty-state">
          <h3>Belum ada pencarian</h3>
          <p>Riwayat pesanan akan tampil di sini sesudah kamu memasukkan kode OTP. Untuk contoh, gunakan email nama@email.com; bila email masih mode simulasi, kode OTP-nya tertulis di terminal server.</p>
        </div>
      </section>
    </div>
  </div>`;
}

export function mountLookup() {
  const form = document.querySelector("#lookup-form");
  const result = document.querySelector("#lookup-result");
  const stepEmail = document.querySelector("#otp-step-email");
  const stepCode = document.querySelector("#otp-step-code");
  const emailInput = form.elements.email;
  const codeInput = form.elements.code;
  if (!form) return;

  let currentEmail = "";

  async function requestOtp() {
    const email = emailInput.value.trim().toLowerCase();
    if (!validateEmail(email)) {
      setFieldError(emailInput, "Isi alamat email yang dipakai saat memesan.");
      return;
    }
    setFieldError(emailInput, "");
    const button = stepEmail.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      await api("/api/orders/otp/request", { method: "POST", body: { email } });
      currentEmail = email;
      document.querySelector("#otp-email-label").textContent = email;
      stepEmail.hidden = true;
      stepCode.hidden = false;
      codeInput.value = "";
      codeInput.focus();
      toast("Kode OTP dikirim. Periksa email kamu ya, cek juga folder spam.");
    } catch (error) {
      toast(error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  async function verifyOtp() {
    const code = codeInput.value.trim();
    if (!/^\d{6}$/.test(code)) {
      setFieldError(codeInput, "Kode OTP isinya 6 digit angka dari email kamu.");
      return;
    }
    setFieldError(codeInput, "");
    const button = stepCode.querySelector("button[type=submit]");
    button.disabled = true;
    result.innerHTML = `
      <div class="card card-pad" role="status">
        <h3>Sedang memuat</h3>
        <p class="muted">Kami sedang mengambil riwayat pesanan kamu.</p>
        <div class="skeleton" aria-hidden="true"><div></div><div></div><div></div></div>
      </div>`;
    try {
      const data = await api("/api/orders/otp/verify", { method: "POST", body: { email: currentEmail, code } });
      // Email ini terbukti milik pemesan; ingat sebagai kontak tamu supaya
      // tombol bayar, batal, dan kirim ulang e-tiket di kartu pesanan
      // diakui server sebagai pemilik pesanan.
      rememberGuestContact(currentEmail);
      const orders = data.orders || [];
      if (!orders.length) {
        result.innerHTML = `
          <div class="card empty-state">
            <h3>Belum ada pesanan</h3>
            <p>Email ${escapeHTML(currentEmail)} belum pernah dipakai memesan di sini.</p>
          </div>`;
        return;
      }
      result.innerHTML = `
        <h2 class="lookup-history-title">Riwayat pesanan (${orders.length})</h2>
        <div class="lookup-history">
          ${orders.map((order) => orderCard(order, { showBuyer: true })).join("")}
        </div>`;
    } catch (error) {
      setFieldError(codeInput, error.message);
      result.innerHTML = `
        <div class="card empty-state">
          <h3>Belum ada pencarian</h3>
          <p>Masukkan kode OTP dari email kamu untuk melihat riwayat pesanan di sini.</p>
        </div>`;
    } finally {
      button.disabled = false;
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!stepCode.hidden) await verifyOtp();
    else await requestOtp();
  });

  document.querySelector("#otp-resend")?.addEventListener("click", async () => {
    emailInput.value = currentEmail;
    await requestOtp();
  });

  document.querySelector("#otp-change-email")?.addEventListener("click", () => {
    stepCode.hidden = true;
    stepEmail.hidden = false;
    setFieldError(codeInput, "");
    emailInput.focus();
  });
}
