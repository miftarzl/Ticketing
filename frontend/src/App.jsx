import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppProvider } from "./context/AppContext";
import { Layout } from "./components/Layout";
import { HomePage } from "./pages/HomePage";
import { TicketsPage } from "./pages/TicketsPage";
import { WahanaPage } from "./pages/WahanaPage";
import { WahanaDetailPage } from "./pages/WahanaDetailPage";
import { AboutPage } from "./pages/AboutPage";
import { BookingPage } from "./pages/BookingPage";
import { LookupPage } from "./pages/LookupPage";
import { SuccessPage } from "./pages/SuccessPage";
import { TicketPage } from "./pages/TicketPage";
import { AdminLoginPage } from "./pages/AdminLoginPage";
import { AdminPage } from "./pages/AdminPage";
import { ScanPage } from "./pages/ScanPage";
import {
  ChangePasswordPage,
  ForgotPasswordPage,
  LoginPage,
  OrdersPage,
  ProfilePage,
  RegisterPage,
  ResetPasswordPage,
} from "./pages/AccountPages";

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/admin-login" element={<AdminLoginPage />} />
          <Route path="/admin" element={<AdminPage defaultTab="overview" />} />
          <Route path="/panel" element={<AdminPage defaultTab="overview" />} />
          <Route path="/peran" element={<AdminPage defaultTab="roles" />} />
          <Route path="/scan" element={<ScanPage />} />

          <Route
            path="*"
            element={
              <Layout>
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/tiket" element={<TicketsPage />} />
                  <Route path="/wahana" element={<WahanaPage />} />
                  <Route path="/wahana/:slug" element={<WahanaDetailPage />} />
                  <Route path="/tentang" element={<AboutPage />} />
                  <Route path="/pemesanan" element={<BookingPage />} />
                  <Route path="/cek-pesanan" element={<LookupPage />} />
                  <Route path="/pembayaran-berhasil" element={<SuccessPage />} />
                  <Route path="/e-tiket" element={<TicketPage />} />
                  <Route path="/masuk" element={<LoginPage />} />
                  <Route path="/daftar" element={<RegisterPage />} />
                  <Route path="/profil" element={<ProfilePage />} />
                  <Route path="/pesanan" element={<OrdersPage />} />
                  <Route path="/lupa-sandi" element={<ForgotPasswordPage />} />
                  <Route path="/reset-sandi" element={<ResetPasswordPage />} />
                  <Route path="/ganti-sandi" element={<ChangePasswordPage />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Layout>
            }
          />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}
