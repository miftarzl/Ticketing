import QRCode from "qrcode";
import { jsPDF } from "jspdf";
import { formatIDR, formatVisitDate, visitorsText } from "./api";

export async function qrImageDataURL(payload) {
  if (!payload) return "";
  try {
    return await QRCode.toDataURL(String(payload), {
      width: 360,
      margin: 2,
      errorCorrectionLevel: "M",
    });
  } catch {
    return "";
  }
}

export function barcodeDataURL(text) {
  const clean = String(text || "").toUpperCase();
  if (!clean) return "";
  // Code 39 simple canvas renderer
  const CODE39 = {
    "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn",
    "4": "nnnwwnnnw", "5": "wnnwwnnnn", "6": "nnwwwnnnn", "7": "nnnwnnwnw",
    "8": "wnnwnnwnn", "9": "nnwwnnwnn", "A": "wnnnnwnnw", "B": "nnwnnwnnw",
    "C": "wnwnnwnnn", "D": "nnnnwwnnw", "E": "wnnnwwnnn", "F": "nnwnwwnnn",
    "G": "nnnnnwwnw", "H": "wnnnnwwnn", "I": "nnwnnwwnn", "J": "nnnnwwwnn",
    "K": "wnnnnnnww", "L": "nnwnnnnww", "M": "wnwnnnnwn", "N": "nnnnwnnww",
    "O": "wnnnwnnwn", "P": "nnwnwnnwn", "Q": "nnnnnnwww", "R": "wnnnnnwwn",
    "S": "nnwnnnwwn", "T": "nnnnwnwwn", "U": "wwnnnnnnw", "V": "nwwnnnnnw",
    "W": "wwwnnnnnn", "X": "nwnnwnnnw", "Y": "wwnnwnnnn", "Z": "nwwnwnnnn",
    "-": "nwnnnnwnw", "*": "nwnnwnwnn",
  };
  const full = `*${clean.replace(/[^0-9A-Z-]/g, "-")}*`;
  const narrow = 2;
  const wide = 5;
  let totalW = 20;
  for (const ch of full) {
    const pat = CODE39[ch] || CODE39["-"];
    for (const c of pat) totalW += c === "w" ? wide : narrow;
    totalW += narrow;
  }
  const canvas = document.createElement("canvas");
  canvas.width = totalW;
  canvas.height = 68;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000000";
  let x = 10;
  for (const ch of full) {
    const pat = CODE39[ch] || CODE39["-"];
    for (let i = 0; i < pat.length; i += 1) {
      const w = pat[i] === "w" ? wide : narrow;
      if (i % 2 === 0) ctx.fillRect(x, 6, w, 46);
      x += w;
    }
    x += narrow;
  }
  ctx.font = "bold 11px monospace";
  ctx.textAlign = "center";
  ctx.fillText(clean, canvas.width / 2, 63);
  return canvas.toDataURL("image/png");
}

export async function downloadTicketPDF(order, tickets = []) {
  if (!order || order.status !== "paid") {
    throw new Error("E-tiket hanya tersedia untuk pesanan yang sudah dibayar.");
  }
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const qr = await qrImageDataURL(order.qrPayload || order.code);
  const scanCode = order.ticket?.scanCode || order.ticket?.id || order.code;
  const barcode = barcodeDataURL(scanCode);
  const byId = new Map(tickets.map((t) => [t.id, t]));
  const total =
    (order.items || []).reduce((s, it) => s + (byId.get(it.id)?.price || 0) * (it.qty || 0), 0) +
    (order.serviceFee || 0);

  const GREEN_950 = [15, 53, 35];
  const GREEN_900 = [23, 69, 46];
  const GREEN_100 = [227, 238, 230];
  const GOLD = [201, 150, 46];
  const GOLD_SOFT = [231, 215, 182];
  const INK = [26, 31, 28];
  const MUTED = [102, 113, 104];
  const LINE = [216, 220, 210];
  const WHITE = [255, 255, 255];

  const X = 15, Y = 18, W = 180, H = 134, R = 4;
  const STUB_X = X + 122;
  doc.setFillColor(...WHITE);
  doc.setDrawColor(...LINE);
  doc.roundedRect(X, Y, W, H, R, R, "FD");

  doc.setFillColor(...GREEN_900);
  doc.roundedRect(X, Y, W, 32, R, R, "F");
  doc.rect(X, Y + 16, W, 16, "F");
  doc.setFillColor(...GOLD);
  doc.rect(X, Y + 32, W, 1.4, "F");

  doc.setTextColor(...GOLD_SOFT);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.text("E - T I K E T", X + 8, Y + 10);
  doc.setTextColor(...WHITE);
  doc.setFontSize(17);
  doc.text("TMII Tiket", X + 8, Y + 19);
  doc.setFontSize(9.5);
  doc.setFont("helvetica", "normal");
  doc.text(`Kode pesanan ${order.code}`, X + 8, Y + 27);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  const statusText = "Sudah dibayar";
  const statusW = doc.getTextWidth(statusText) + 10;
  doc.setFillColor(...WHITE);
  doc.roundedRect(X + W - statusW - 8, Y + 10, statusW, 9, 4.5, 4.5, "F");
  doc.setTextColor(...GREEN_900);
  doc.text(statusText, X + W - statusW - 3, Y + 16.2);

  const title = (order.items || [])
    .map((item) => `${item.qty} x ${byId.get(item.id)?.name || item.id}`)
    .join(" dan ");
  doc.setTextColor(...INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  const titleLines = doc.splitTextToSize(title, 106);
  doc.text(titleLines.slice(0, 2), X + 8, Y + 44);

  const chips = [
    { text: formatVisitDate(order.date), fill: GREEN_100, color: GREEN_950 },
    { text: visitorsText(order), fill: GREEN_100, color: GREEN_950 },
    { text: `Total ${formatIDR(total)}`, fill: GOLD_SOFT, color: INK },
  ];
  doc.setFontSize(8.5);
  let chipX = X + 8;
  let chipY = Y + 56;
  chips.forEach((chip) => {
    const w = doc.getTextWidth(chip.text) + 8;
    if (chipX + w > STUB_X - 4) {
      chipX = X + 8;
      chipY += 10;
    }
    doc.setFillColor(...chip.fill);
    doc.roundedRect(chipX, chipY, w, 7.5, 3.75, 3.75, "F");
    doc.setTextColor(...chip.color);
    doc.setFont("helvetica", "bold");
    doc.text(chip.text, chipX + 4, chipY + 5.2);
    chipX += w + 3;
  });

  const cells = [
    ["Tanggal kunjungan", formatVisitDate(order.date)],
    ["Jumlah pengunjung", visitorsText(order)],
    ["Nama pemesan", order.buyer?.name || "-"],
    ["Email / WhatsApp", `${order.buyer?.email || "-"} (${order.buyer?.whatsapp || "-"})`],
    ["Kode pindai", scanCode],
    ["Total bayar", formatIDR(total)],
  ];
  let cy = Y + 78;
  cells.forEach(([label, val], idx) => {
    const col = idx % 2 === 0 ? X + 8 : X + 66;
    if (idx > 0 && idx % 2 === 0) cy += 16;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(label, col, cy);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(...INK);
    doc.text(doc.splitTextToSize(String(val), 52).slice(0, 2), col, cy + 4.5);
  });

  doc.setDrawColor(...LINE);
  doc.setLineDashPattern([1.5, 1.5], 0);
  doc.line(STUB_X, Y + 36, STUB_X, Y + H - 4);
  doc.setLineDashPattern([], 0);

  if (qr) {
    doc.addImage(qr, "PNG", STUB_X + 7, Y + 40, 44, 44);
  }
  if (barcode) {
    doc.addImage(barcode, "PNG", STUB_X + 5, Y + 90, 48, 16);
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text("Scan QR di gerbang masuk TMII.", STUB_X + 29, Y + 114, { align: "center" });

  doc.save(`E-Tiket-${order.code}.pdf`);
}
