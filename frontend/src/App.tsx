import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import { AppLayout } from './components/AppLayout';
import { AuditAdminPage } from './pages/AuditAdminPage';
import { DashboardPage } from './pages/DashboardPage';
import { InventoryAdminPage } from './pages/InventoryAdminPage';
import { LoginPage } from './pages/LoginPage';
import { PosPage } from './pages/PosPage';
import { PromotionsAdminPage } from './pages/PromotionsAdminPage';
import { ReportsAdminPage } from './pages/ReportsAdminPage';
import { SalesHistoryAdminPage } from './pages/SalesHistoryAdminPage';
import { UsersAdminPage } from './pages/UsersAdminPage';

function RequireAuthGate() {
  const { token, ready } = useAuth();
  if (!token) return <Navigate to="/login" replace />;
  if (!ready)
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-sm text-slate-500">
        Sincronizando sucursal…
      </div>
    );
  return <Outlet />;
}

function AdminOnlyOutlet() {
  const { user } = useAuth();
  if (user?.role !== 'ADMIN') return <Navigate to="/pos" replace />;
  return <Outlet />;
}

function Home() {
  const { user } = useAuth();
  if (user?.role === 'ADMIN') return <DashboardPage />;
  return <Navigate to="/pos" replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuthGate />}>
        <Route element={<AppLayout />}>
          <Route index element={<Home />} />
          <Route path="pos" element={<PosPage />} />
          <Route element={<AdminOnlyOutlet />}>
            <Route path="admin/inventory" element={<InventoryAdminPage />} />
            <Route path="admin/promotions" element={<PromotionsAdminPage />} />
            <Route path="admin/sales" element={<SalesHistoryAdminPage />} />
            <Route path="admin/reports" element={<ReportsAdminPage />} />
            <Route path="admin/audit" element={<AuditAdminPage />} />
            <Route path="admin/users" element={<UsersAdminPage />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
