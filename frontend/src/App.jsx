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
import { LoyaltyPage } from "./pages/LoyaltyPage";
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
          <Route path="/roles" element={<AdminPage defaultTab="roles" />} />
          <Route path="/scan" element={<ScanPage />} />

          <Route
            path="*"
            element={
              <Layout>
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/tickets" element={<TicketsPage />} />
                  <Route path="/attractions" element={<WahanaPage />} />
                  <Route path="/attractions/:slug" element={<WahanaDetailPage />} />
                  <Route path="/about" element={<AboutPage />} />
                  <Route path="/booking" element={<BookingPage />} />
                  <Route path="/check-order" element={<LookupPage />} />
                  <Route path="/payment-success" element={<SuccessPage />} />
                  <Route path="/e-ticket" element={<TicketPage />} />
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/register" element={<RegisterPage />} />
                  <Route path="/profile" element={<ProfilePage />} />
                  <Route path="/loyalty" element={<LoyaltyPage />} />
                  <Route path="/orders" element={<OrdersPage />} />
                  <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                  <Route path="/reset-password" element={<ResetPasswordPage />} />
                  <Route path="/change-password" element={<ChangePasswordPage />} />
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
