import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiJson } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { formatMoney } from '../lib/money';

type AuditActivity = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  createdAt: string;
  user?: { email: string } | null;
};

type Summary = {
  branchId: string;
  salesToday: {
    _count: number;
    _sum: { total: unknown | null; profit: unknown | null };
  };
  lowStockProducts: number;
  topToday: Array<{ productId: string; name: string; qty: string; revenue: string }>;
  activity?: AuditActivity[];
};

export function DashboardPage() {
  const { token, activeBranchId, ready } = useAuth();
  const [data, setData] = useState<Summary | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !ready || !activeBranchId) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiJson<Summary>('/dashboard/summary', { method: 'GET' }, activeBranchId, token);
        if (cancelled) return;
        setErr(null);
        setData(res);
      } catch (e: unknown) {
        if (cancelled) return;
        setErr(e instanceof Error ? e.message : String(e));
        setData(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, activeBranchId, ready]);

  if (!activeBranchId)
    return (
      <p className="text-slate-400">
        Elige sede para enviar <code className="text-sky-400">X-Branch-Id</code>.
      </p>
    );

  if (err) return <p className="text-rose-300">{err}</p>;
  if (!data) return <p className="text-slate-500">Cargando resumen…</p>;

  const total = data.salesToday._sum.total != null ? String(data.salesToday._sum.total) : '0';
  const profit = data.salesToday._sum.profit != null ? String(data.salesToday._sum.profit) : '0';
  const act = Array.isArray(data.activity) ? data.activity : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-white">Panel (hoy)</h1>
          <p className="mt-1 text-sm text-slate-500">
            Sede <code className="text-slate-400">{data.branchId}</code>
          </p>
        </div>
        <nav className="flex flex-wrap gap-2 text-xs">
          <Link
            className="rounded border border-surface-border px-2 py-1 text-accent hover:bg-surface"
            to="/admin/reports"
          >
            Reportes
          </Link>
          <Link
            className="rounded border border-surface-border px-2 py-1 text-accent hover:bg-surface"
            to="/admin/sales"
          >
            Hist. ventas
          </Link>
          <Link
            className="rounded border border-surface-border px-2 py-1 text-accent hover:bg-surface"
            to="/admin/audit"
          >
            Auditoría
          </Link>
          <Link
            className="rounded border border-surface-border px-2 py-1 text-accent hover:bg-surface"
            to="/admin/users"
          >
            Usuarios
          </Link>
        </nav>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-surface-border bg-surface-raised p-4">
          <div className="text-xs uppercase tracking-wide text-slate-500">Ventas cerradas</div>
          <div className="mt-2 text-2xl font-semibold text-white">{data.salesToday._count}</div>
        </div>
        <div className="rounded-lg border border-surface-border bg-surface-raised p-4">
          <div className="text-xs uppercase tracking-wide text-slate-500">Total facturado</div>
          <div className="mt-2 text-2xl font-semibold text-white">{total}</div>
        </div>
        <div className="rounded-lg border border-surface-border bg-surface-raised p-4">
          <div className="text-xs uppercase tracking-wide text-slate-500">Margen estimado</div>
          <div className="mt-2 text-2xl font-semibold text-emerald-300">{profit}</div>
        </div>
      </div>

      <div className="rounded-lg border border-surface-border bg-surface-raised p-4">
        <div className="text-sm font-medium text-white">Stock bajo</div>
        <p className="mt-1 text-sm text-slate-400">{data.lowStockProducts} SKU bajo el mínimo</p>
      </div>

      <div className="rounded-lg border border-surface-border bg-surface-raised p-4">
        <div className="mb-3 text-sm font-medium text-white">Top cantidad vendida hoy</div>
        <ul className="divide-y divide-surface-border">
          {data.topToday.length === 0 && (
            <li className="py-3 text-sm text-slate-500">Sin líneas registradas.</li>
          )}
          {data.topToday.map((r) => (
            <li key={r.productId} className="flex justify-between gap-4 py-2 text-sm">
              <span className="text-slate-200">{r.name}</span>
              <span className="tabular-nums text-slate-500">
                {r.qty} · {formatMoney(r.revenue)}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded-lg border border-surface-border bg-surface-raised p-4">
        <div className="mb-3 text-sm font-medium text-white">Actividad reciente</div>
        {act.length === 0 ? (
          <p className="text-sm text-slate-500">Sin eventos cargados.</p>
        ) : (
          <ul className="max-h-64 space-y-2 overflow-auto text-xs text-slate-400">
            {act.map((a) => (
              <li key={a.id} className="rounded border border-surface-border bg-surface px-2 py-1">
                <span className="text-slate-500">{new Date(a.createdAt).toLocaleString()}</span>{' '}
                <span className="font-mono text-accent">{a.action}</span>
                {' · '}
                {a.entityType}{' '}
                {a.entityId ? `#${a.entityId.slice(0, 8)}…` : ''}{' '}
                {a.user?.email ? (
                  <>
                    {'— '}
                    <span className="text-slate-300">{a.user.email}</span>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
