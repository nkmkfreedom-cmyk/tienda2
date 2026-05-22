import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

const linkCls = ({ isActive }: { isActive: boolean }) =>
  `rounded px-3 py-1.5 text-sm font-medium ${isActive ? 'bg-accent/20 text-sky-300' : 'text-slate-400 hover:bg-surface-raised'}`;

export function AppLayout() {
  const { user, branches, activeBranchId, selectBranch, logout, token, ready } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  return (
    <div className="flex min-h-screen flex-col bg-surface">
      <header className="border-b border-surface-border bg-surface-raised px-4 py-3">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-lg font-semibold tracking-tight text-white">POS Tienda</span>
            {!ready ? (
              <span className="text-xs text-slate-500">Cargando…</span>
            ) : branches.length <= 1 ? (
              activeBranchId && (
                <span className="rounded border border-surface-border px-2 py-0.5 text-xs text-slate-400">
                  {branches.find((b) => b.id === activeBranchId)?.name ?? activeBranchId}
                </span>
              )
            ) : (
              <label className="flex items-center gap-2 text-xs text-slate-400">
                <span>Sucursal</span>
                <select
                  className="rounded border border-surface-border bg-surface px-2 py-1 text-sm text-white focus:border-accent focus:outline-none"
                  disabled={!isAdmin}
                  value={activeBranchId ?? ''}
                  onChange={(e) => selectBranch(e.target.value)}
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                {!isAdmin && (
                  <span className="text-slate-600" title="Solo ADMIN puede cambiar de sede">
                    (solo lectura)
                  </span>
                )}
              </label>
            )}
          </div>
          <nav className="flex flex-wrap items-center gap-1">
            {isAdmin && (
              <>
                <NavLink to="/" end className={linkCls}>
                  Panel
                </NavLink>
                <NavLink to="/admin/inventory" className={linkCls}>
                  Inventario
                </NavLink>
                <NavLink to="/admin/promotions" className={linkCls}>
                  Promos
                </NavLink>
                <NavLink to="/admin/sales" className={linkCls}>
                  Ventas
                </NavLink>
                <NavLink to="/admin/reports" className={linkCls}>
                  Reportes
                </NavLink>
                <NavLink to="/admin/audit" className={linkCls}>
                  Auditoría
                </NavLink>
                <NavLink to="/admin/users" className={linkCls}>
                  Usuarios
                </NavLink>
              </>
            )}
            <NavLink to="/pos" className={linkCls}>
              Caja
            </NavLink>
            <button
              type="button"
              onClick={() => logout()}
              className="rounded px-3 py-1.5 text-sm font-medium text-rose-300 hover:bg-rose-500/10"
            >
              Salir {token ? `(${user?.email ?? ''})` : ''}
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 p-4">
        <Outlet />
      </main>
    </div>
  );
}
