import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { apiRequest, getStoredSession, setStoredSession, orderTotal as calcOrderTotal } from "../lib/api";

const AppContext = createContext(null);

const CART_KEY = "tmii-cart-v2";
const GUEST_CONTACT_KEY = "tmii-guest-contact";

export function guestContact() {
  try {
    return sessionStorage.getItem(GUEST_CONTACT_KEY) || "";
  } catch {
    return "";
  }
}

export function rememberGuestContact(contact) {
  try {
    if (contact) sessionStorage.setItem(GUEST_CONTACT_KEY, String(contact));
  } catch {
    // ignore
  }
}

function loadInitialCart(defaultDate = "2026-12-26") {
  try {
    const saved = JSON.parse(localStorage.getItem(CART_KEY));
    if (!saved || typeof saved !== "object") {
      return { date: defaultDate, adults: 1, children: 0, category: "semua", items: {} };
    }
    return {
      date: saved.date || defaultDate,
      category: saved.category || "semua",
      items: saved.items && typeof saved.items === "object" ? saved.items : {},
      adults: 1,
      children: 0,
    };
  } catch {
    return { date: defaultDate, adults: 1, children: 0, category: "semua", items: {} };
  }
}

function loadSnapScript(clientKey) {
  return new Promise((resolve, reject) => {
    if (window.snap) return resolve(window.snap);
    const existing = document.querySelector("#midtrans-snap-script");
    if (existing) {
      existing.addEventListener("load", () => resolve(window.snap));
      existing.addEventListener("error", () => reject(new Error("Gagal memuat Midtrans Snap")));
      return;
    }
    const script = document.createElement("script");
    script.id = "midtrans-snap-script";
    script.src = "https://app.sandbox.midtrans.com/snap/snap.js";
    script.setAttribute("data-client-key", clientKey);
    script.onload = () => resolve(window.snap);
    script.onerror = () => reject(new Error("Gagal memuat Midtrans Snap"));
    document.head.appendChild(script);
  });
}

export function AppProvider({ children }) {
  const [config, setConfig] = useState({
    accountsEnabled: false,
    serviceFee: 5000,
    defaultVisitDate: "2026-12-26",
    coordinates: { lat: -6.30167, lng: 106.89667 },
    payments: { enabled: false, clientKey: "" },
  });
  const [catalog, setCatalog] = useState({
    tickets: [],
    wahana: [],
    paymentMethods: [],
    timeSlots: [],
  });
  const [catalogLoaded, setCatalogLoaded] = useState(false);

  const [cart, setCartState] = useState(() => loadInitialCart());
  const [siteSession, setSiteSession] = useState(() => getStoredSession("site"));
  const [adminSession, setAdminSession] = useState(() => getStoredSession("admin"));
  const [toasts, setToasts] = useState([]);
  const [paymentModalOrder, setPaymentModalOrder] = useState(null);

  const toast = useCallback((message, type = "success") => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([apiRequest("/api/config"), apiRequest("/api/catalog")])
      .then(([cfg, cat]) => {
        if (!active) return;
        setConfig(cfg);
        setCatalog({
          tickets: cat.tickets || [],
          wahana: cat.wahana || [],
          paymentMethods: cat.paymentMethods || [],
          timeSlots: cat.timeSlots || [],
        });
        setCatalogLoaded(true);
      })
      .catch((err) => {
        if (active) {
          toast(err.message, "error");
          setCatalogLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, [toast]);

  const updateCart = useCallback((updater) => {
    setCartState((prev) => {
      const next = typeof updater === "function" ? updater(prev) : { ...prev, ...updater };
      localStorage.setItem(CART_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const ticketById = useCallback(
    (id) => catalog.tickets.find((t) => t.id === id),
    [catalog.tickets],
  );

  const cartEntries = useMemo(
    () =>
      Object.entries(cart.items || {})
        .map(([id, qty]) => ({ ticket: ticketById(id), qty }))
        .filter((e) => e.ticket && e.qty > 0),
    [cart.items, ticketById],
  );

  const cartCount = useMemo(
    () => cartEntries.reduce((sum, e) => sum + e.qty, 0),
    [cartEntries],
  );

  const visitorCount = (Number(cart.adults) || 0) + (Number(cart.children) || 0);

  const cartSubtotal = useMemo(
    () =>
      cartEntries.reduce(
        (sum, e) => sum + e.ticket.price * (e.ticket.perPerson ? visitorCount : e.qty),
        0,
      ),
    [cartEntries, visitorCount],
  );

  const addTicket = useCallback(
    (ticketId) => {
      const ticket = ticketById(ticketId);
      if (!ticket) return;
      const hasPackage = cartEntries.some((e) => e.ticket.category === "paket");
      const hasNonPackage = cartEntries.some((e) => e.ticket.category !== "paket");
      if (ticket.category === "paket" && hasNonPackage) {
        toast("Paket Paspor Keluarga sudah mencakup semua tiket. Hapus tiket lain dulu ya.", "error");
        return;
      }
      if (ticket.category !== "paket" && hasPackage) {
        toast("Pesananmu sudah berisi Paket Paspor Keluarga yang mencakup semua tiket.", "error");
        return;
      }
      updateCart((prev) => ({
        ...prev,
        items: {
          ...prev.items,
          [ticketId]: ticket.perPerson ? 1 : (prev.items[ticketId] || 0) + 1,
        },
      }));
      toast("Tiket ditambahkan ke pesanan.");
    },
    [cartEntries, ticketById, toast, updateCart],
  );

  const removeTicket = useCallback(
    (ticketId) => {
      updateCart((prev) => {
        const items = { ...prev.items };
        delete items[ticketId];
        return { ...prev, items };
      });
      toast("Tiket dihapus dari pesanan.");
    },
    [toast, updateCart],
  );

  const setTicketQty = useCallback(
    (ticketId, qty) => {
      updateCart((prev) => {
        const items = { ...prev.items };
        if (qty <= 0) delete items[ticketId];
        else items[ticketId] = qty;
        return { ...prev, items };
      });
    },
    [updateCart],
  );

  const setTicketSlot = useCallback(
    (ticketId, timeSlot) => {
      updateCart((prev) => ({
        ...prev,
        slots: { ...(prev.slots || {}), [ticketId]: timeSlot },
      }));
    },
    [updateCart],
  );

  const clearCart = useCallback(() => {
    updateCart((prev) => ({ ...prev, items: {}, slots: {}, adults: 1, children: 0 }));
  }, [updateCart]);

  const setSession = useCallback((area, data) => {
    setStoredSession(area, data);
    if (area === "admin") setAdminSession(data);
    else setSiteSession(data);
  }, []);

  const logout = useCallback(
    async (area = "site") => {
      try {
        await apiRequest("/api/logout", { method: "POST", area });
      } catch {
        // ignore
      }
      setSession(area, null);
    },
    [setSession],
  );

  const hasPermission = useCallback(
    (perm, area = "admin") => {
      const user = area === "admin" ? adminSession?.user : siteSession?.user;
      return Boolean(user?.permissions?.includes(perm));
    },
    [adminSession, siteSession],
  );

  const openPayment = useCallback(
    async (order, onSuccessNavigate) => {
      if (config.payments?.enabled && config.payments?.clientKey) {
        try {
          toast("Membuka jendela pembayaran Midtrans...");
          const [{ token }] = await Promise.all([
            apiRequest(`/api/orders/${order.code}/payment-token`, {
              method: "POST",
              body: { contact: guestContact() },
            }),
            loadSnapScript(config.payments.clientKey),
          ]);
          window.snap.pay(token, {
            onSuccess: async () => {
              await apiRequest(`/api/orders/${order.code}/pay`, {
                method: "POST",
                body: { contact: guestContact() },
              });
              try {
                sessionStorage.setItem("tmii-just-paid", order.code);
              } catch {
                // ignore
              }
              if (onSuccessNavigate) onSuccessNavigate(`/pembayaran-berhasil?kode=${order.code}`);
            },
            onPending: () => {
              toast("Pembayaran menunggu penyelesaian. Selesaikan sebelum batas waktunya ya.");
              if (onSuccessNavigate) onSuccessNavigate(config.accountsEnabled ? "/pesanan" : "/cek-pesanan");
            },
            onError: () => {
              toast("Pembayaran gagal di Midtrans. Coba bayar lagi dari Cek Pesanan.", "error");
            },
            onClose: () => {
              toast("Jendela pembayaran ditutup. Pesanan tersimpan di Cek Pesanan.");
            },
          });
          return;
        } catch (err) {
          toast(err.message, "error");
          return;
        }
      }
      setPaymentModalOrder({ order, onSuccessNavigate });
    },
    [config, toast],
  );

  const getOrderTotal = useCallback(
    (order) => calcOrderTotal(order, catalog.tickets),
    [catalog.tickets],
  );

  const value = {
    config,
    catalog,
    catalogLoaded,
    cart,
    updateCart,
    cartEntries,
    cartCount,
    visitorCount,
    cartSubtotal,
    ticketById,
    addTicket,
    removeTicket,
    setTicketQty,
    setTicketSlot,
    clearCart,
    siteUser: siteSession?.user || null,
    adminUser: adminSession?.user || null,
    setSession,
    logout,
    hasPermission,
    toasts,
    toast,
    paymentModalOrder,
    setPaymentModalOrder,
    openPayment,
    getOrderTotal,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
