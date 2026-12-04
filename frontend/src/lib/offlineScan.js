const OFFLINE_SCAN_STORAGE_KEY = "tmii-offline-scan-v1";

export function getOfflineScanStorageKey(email) {
  return `${OFFLINE_SCAN_STORAGE_KEY}:${String(email || "scanner").toLowerCase()}`;
}

export function loadOfflineScanState(storageKey) {
  try {
    const state = JSON.parse(localStorage.getItem(storageKey) || "{}");
    const manifest = state.manifest || null;
    const hasManifests =
      state.manifests && typeof state.manifests === "object" && !Array.isArray(state.manifests);
    const hasScannedTicketIds =
      state.scannedTicketIds &&
      typeof state.scannedTicketIds === "object" &&
      !Array.isArray(state.scannedTicketIds);
    return {
      manifest,
      manifests: hasManifests
        ? state.manifests
        : manifest?.manifest?.date
          ? { [manifest.manifest.date]: manifest }
          : {},
      scannedTicketIds: hasScannedTicketIds ? state.scannedTicketIds : {},
      pendingScans: Array.isArray(state.pendingScans) ? state.pendingScans : [],
      syncResults: Array.isArray(state.syncResults) ? state.syncResults : [],
    };
  } catch {
    return { manifest: null, manifests: {}, scannedTicketIds: {}, pendingScans: [], syncResults: [] };
  }
}

export function saveOfflineScanState(storageKey, state) {
  localStorage.setItem(storageKey, JSON.stringify(state));
}

export function createOfflineScanId() {
  return crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function decodeQRToken(token) {
  try {
    const encoded = token.split(".")[1];
    if (!encoded) return null;
    const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

export function findOfflineTicket(rawValue, manifest, now = Date.now()) {
  const clean = String(rawValue || "").trim();
  if (!clean || !manifest?.manifest || !Array.isArray(manifest.manifest.tickets)) return null;
  if (manifest.manifest.date !== new Date(now).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" })) return null;
  if (Date.parse(manifest.manifest.expiresAt) <= now) return null;

  const token = clean.startsWith("T1.") ? clean : "";
  const payload = token ? decodeQRToken(token) : null;
  let ticket;
  if (token) {
    if (!payload || payload.date !== manifest.manifest.date) return null;
    if (payload.step !== undefined) {
      const currentStep = Math.floor(now / 30000);
      if (payload.step !== currentStep && payload.step !== currentStep - 1) return null;
    }
    ticket = manifest.manifest.tickets.find((item) => item.ticketId === payload.tid);
  } else {
    const upper = clean.toUpperCase();
    ticket = manifest.manifest.tickets.find(
      (item) => item.ticketId === clean || String(item.scanCode || "").toUpperCase() === upper,
    );
  }
  return ticket ? { ticket, qrToken: token } : null;
}
