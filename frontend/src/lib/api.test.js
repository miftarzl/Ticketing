import test from "node:test";
import assert from "node:assert/strict";
import { formatIDR, orderTotal, sha256, validateEmail, validateWhatsApp, visitorsText } from "./api.js";
import { findOfflineTicket } from "./offlineScan.js";

test("validateEmail and validateWhatsApp", () => {
  assert.equal(validateEmail("nama@email.com"), true);
  assert.equal(validateEmail("salah-format"), false);
  assert.equal(validateWhatsApp("081234567890"), true);
  assert.equal(validateWhatsApp("6281234567890"), true);
  assert.equal(validateWhatsApp("12345"), false);
});

test("sha256 produces admin123 hash", async () => {
  assert.equal(
    await sha256("admin123"),
    "240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9",
  );
});

test("sha256 fallback works when Web Crypto is unavailable", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  Object.defineProperty(globalThis, "crypto", { configurable: true, value: undefined });
  try {
    assert.equal(
      await sha256("admin123"),
      "240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9",
    );
  } finally {
    Object.defineProperty(globalThis, "crypto", descriptor);
  }
});

test("visitorsText and orderTotal", () => {
  assert.equal(visitorsText({ adults: 2, children: 1 }), "2 dewasa, 1 anak");
  assert.equal(visitorsText({ adults: 0, children: 0 }), "0 pengunjung");

  const tickets = [
    { id: "tiket-masuk", price: 25000 },
    { id: "anjungan", price: 15000 },
  ];
  const total = orderTotal(
    {
      items: [
        { id: "tiket-masuk", qty: 2 },
        { id: "anjungan", qty: 2 },
      ],
      serviceFee: 5000,
    },
    tickets,
  );
  assert.equal(total, 85000);
  assert.match(formatIDR(85000), /85\.000/);
});

test("findOfflineTicket matches today's signed-QR payload and backup scan code", () => {
  const now = Date.now();
  const date = new Date(now).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
  const payload = {
    tid: "ticket-123",
    date,
    step: Math.floor(now / 30000),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const qrToken = `T1.${encoded}.signature`;
  const manifest = {
    manifest: {
      date,
      expiresAt: new Date(now + 60000).toISOString(),
      tickets: [{ ticketId: "ticket-123", scanCode: "ABC234", orderCode: "TMII-123" }],
    },
  };

  assert.equal(findOfflineTicket(qrToken, manifest, now).ticket.ticketId, "ticket-123");
  const staticPayload = Buffer.from(JSON.stringify({ tid: "ticket-123", date })).toString("base64url");
  assert.equal(findOfflineTicket(`T1.${staticPayload}.signature`, manifest, now).ticket.ticketId, "ticket-123");
  assert.equal(findOfflineTicket("abc234", manifest, now).ticket.orderCode, "TMII-123");
  assert.equal(findOfflineTicket("unknown", manifest, now), null);
});

test("findOfflineTicket rejects stale QR tokens and expired manifests", () => {
  const now = Date.now();
  const date = new Date(now).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
  const encoded = Buffer.from(
    JSON.stringify({ tid: "ticket-123", date, step: Math.floor(now / 30000) - 2 }),
  ).toString("base64url");
  const qrToken = `T1.${encoded}.signature`;
  const manifest = {
    manifest: {
      date,
      expiresAt: new Date(now + 60000).toISOString(),
      tickets: [{ ticketId: "ticket-123", scanCode: "ABC234" }],
    },
  };
  const expiredManifest = {
    manifest: { ...manifest.manifest, expiresAt: new Date(now - 1000).toISOString() },
  };

  assert.equal(findOfflineTicket(qrToken, manifest, now), null);
  assert.equal(findOfflineTicket("ABC234", expiredManifest, now), null);
});
