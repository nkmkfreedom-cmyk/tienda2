import { useEffect, useState } from 'react';
import { apiJson } from '../api/client';
import { useAuth } from '../auth/AuthContext';

type AuditRow = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  payload: unknown;
  branchId: string | null;
  createdAt: string;
  user: { email: string } | null;
};

export function AuditAdminPage() {
  const { token, activeBranchId, ready } = useAuth();
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token || !activeBranchId || !ready) return;
    let c = false;
    void (async () => {
      setBusy(true);
      setErr(null);
      try {
        const list = await apiJson<AuditRow[]>('/audit?take=120', { method: 'GET' }, activeBranchId, token);
        if (!c) setRows(list);
      } catch (e) {
        if (!c) setErr(e instanceof Error ? e.message : String(e));
      } finally {
        if (!c) setBusy(false);
      }
    })();
    return () => {
      c = true;
    };
  }, [token, activeBranchId, ready]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-white">Auditoría</h1>
        <p className="text-sm text-slate-500">Últimas acciones sobre ventas y cierres (global hasta 120 filas).</p>
      </div>
      {err && (
        <p className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{err}</p>
      )}
      <div className="overflow-auto rounded border border-surface-border bg-surface-raised">
        <table className="min-w-full text-left text-xs">
          <thead className="border-b border-surface-border text-slate-400">
            <tr>
              <th className="px-3 py-2">Fecha</th>
              <th className="px-3 py-2">Usuario</th>
              <th className="px-3 py-2">Acción</th>
              <th className="px-3 py-2">Entidad</th>
              <th className="px-3 py-2">Id</th>
              <th className="px-3 py-2">Branch</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-border text-slate-300">
            {busy && rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                  Cargando…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                  Sin registros.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-3 py-2">{new Date(r.createdAt).toLocaleString()}</td>
                  <td className="px-3 py-2">{r.user?.email ?? '—'}</td>
                  <td className="font-mono text-[11px] text-accent">{r.action}</td>
                  <td className="text-slate-400">
                    {r.entityType} {r.entityId ? `#${r.entityId.slice(0, 8)}` : ''}
                  </td>
                  <td className="max-w-[140px] truncate font-mono text-[10px] text-slate-500">{r.entityId ?? '—'}</td>
                  <td className="font-mono text-[10px] text-slate-600">{r.branchId?.slice(0, 8) ?? 'null'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
