import axios from "axios";

const API_BASE = import.meta.env?.VITE_API_BASE_URL || "";

export const SESSION_KEYS = {
  site: "tmii-session-v2",
  admin: "tmii-admin-session-v1",
};

export function getStoredSession(area = "site") {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEYS[area])) || null;
  } catch {
    return null;
  }
}

export function setStoredSession(area, session) {
  if (session) localStorage.setItem(SESSION_KEYS[area], JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEYS[area]);
}

const http = axios.create({
  baseURL: API_BASE,
  headers: { "Content-Type": "application/json" },
});

export async function apiRequest(path, { method = "GET", body, area = "site" } = {}) {
  const sess = getStoredSession(area);
  try {
    const res = await http.request({
      url: path,
      method,
      data: body,
      headers: sess?.token ? { Authorization: `Bearer ${sess.token}` } : {},
    });
    return res.data;
  } catch (err) {
    if (err.response?.data?.error) {
      throw new Error(err.response.data.error);
    }
    if (!err.response) {
      const networkError = new Error("Server Go belum jalan. Jalankan backend dulu di port 8000.");
      networkError.isNetworkError = true;
      throw networkError;
    }
    throw new Error("Permintaan gagal.");
  }
}

export async function sha256(text) {
  const data = new TextEncoder().encode(String(text));
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function formatIDR(amount) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(amount) || 0);
}

export function formatVisitDate(isoDate) {
  if (!isoDate) return "-";
  const date = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

export function visitorsText(row) {
  const adults = Number(row?.adults) || 0;
  const children = Number(row?.children) || 0;
  const parts = [];
  if (adults) parts.push(`${adults} dewasa`);
  if (children) parts.push(`${children} anak`);
  return parts.join(", ") || "0 pengunjung";
}

export function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || "").trim());
}

export function validateWhatsApp(phone) {
  const digits = String(phone || "").replace(/[^\d]/g, "");
  return digits.length >= 10 && digits.length <= 15 && /^(08|628)/.test(digits);
}

export function todayJakarta() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
}

export function orderTotal(order, tickets = []) {
  const byId = new Map(tickets.map((t) => [t.id, t]));
  const itemsTotal = (order?.items || []).reduce((sum, item) => {
    const t = byId.get(item.id);
    return sum + (t ? t.price : 0) * (item.qty || 0);
  }, 0);
  return itemsTotal + (order?.serviceFee || 0);
}
