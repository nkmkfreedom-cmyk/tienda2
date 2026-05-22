import { type FormEvent, useCallback, useMemo, useState } from 'react';
import { apiDownload, apiJson } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { formatMoney } from '../lib/money';

function todayInput(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function ymNow(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

type DailyReport = {
  branchId: string;
  date: string;
  totals: {
    _count: number;
    _sum: {
      total: unknown | null;
      profit: unknown | null;
      discountPromotions: unknown | null;
      manualDiscount: unknown | null;
    };
  };
  topProducts: Array<{ productId: string; name: string; qtySold: string; revenue: string }>;
};

type MonthlyReport = {
  branchId: string;
  month: string;
  totals: {
    _count: number;
    _sum: { total: unknown | null; profit: unknown | null; costSold: unknown | null };
  };
};

export function ReportsAdminPage() {
  const { token, activeBranchId, ready } = useAuth();
  const [date, setDate] = useState(todayInput);
  const [ym, setYm] = useState(ymNow);
  const [daily, setDaily] = useState<DailyReport | null>(null);
  const [monthly, setMonthly] = useState<MonthlyReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [csvBusy, setCsvBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const can = useMemo(() => !!(token && activeBranchId && ready), [token, activeBranchId, ready]);

  const loadDaily = useCallback(async () => {
    if (!can || !token || !activeBranchId) return;
    setBusy(true);
    setErr(null);
    try {
      const d = `${date}`;
      const r = await apiJson<DailyReport>(
        `/sales/report/daily?date=${encodeURIComponent(d)}`,
        { method: 'GET' },
        activeBranchId,
        token,
      );
      setDaily(r);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [can, token, activeBranchId, date]);

  const loadMonthly = useCallback(async () => {
    if (!can || !token || !activeBranchId) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await apiJson<MonthlyReport>(
        `/sales/report/monthly?ym=${encodeURIComponent(ym)}`,
        { method: 'GET' },
        activeBranchId,
        token,
      );
      setMonthly(r);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [can, token, activeBranchId, ym]);

  async function csvExport(ev: FormEvent) {
    ev.preventDefault();
    if (!token || !activeBranchId) return;
    setCsvBusy(true);
    setErr(null);
    try {
      await apiDownload(
        `/sales/export/month.csv?ym=${encodeURIComponent(ym)}`,
        activeBranchId,
        token,
        `ventas-${ym}.csv`,
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setCsvBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div>
        <h1 className="text-xl font-semibold text-white">Reportes</h1>
        <p className="text-sm text-slate-500">
          Consolidados por sucursal actual (<code className="text-slate-400">X-Branch-Id</code>).
        </p>
      </div>

      {err && (
        <p className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{err}</p>
      )}

      <section className="rounded border border-surface-border bg-surface-raised p-4">
        <h2 className="text-sm font-semibold text-white">Día</h2>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-xs text-slate-400">
            Fecha
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="mt-1 block rounded border border-surface-border bg-surface px-2 py-1 text-sm text-white"
            />
          </label>
          <button
            type="button"
            disabled={busy || !can}
            onClick={() => void loadDaily()}
            className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-surface hover:bg-sky-400 disabled:opacity-50"
          >
            Cargar
          </button>
        </div>
        {daily && (
          <div className="mt-4 space-y-3 text-sm text-slate-300">
            <p>
              Ventas: <strong className="text-white">{daily.totals._count}</strong> · Total{' '}
              <span className="tabular-nums text-white">{formatMoney(daily.totals._sum.total)}</span> · Ganancia{' '}
              <span className="tabular-nums text-emerald-300">{formatMoney(daily.totals._sum.profit)}</span>
            </p>
            <div>
              <p className="text-xs uppercase text-slate-500">Top productos ese día</p>
              <ul className="mt-1 divide-y divide-surface-border rounded border border-surface-border bg-surface text-xs">
                {daily.topProducts.length === 0 && (
                  <li className="px-2 py-2 text-slate-500">Sin datos.</li>
                )}
                {daily.topProducts.map((p) => (
                  <li key={p.productId} className="flex justify-between px-2 py-1.5">
                    <span>{p.name}</span>
                    <span className="tabular-nums text-slate-500">
                      {p.qtySold} u · {formatMoney(p.revenue)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>

      <section className="rounded border border-surface-border bg-surface-raised p-4">
        <h2 className="text-sm font-semibold text-white">Mes</h2>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-xs text-slate-400">
            Año-mes
            <input
              type="month"
              value={ym}
              onChange={(e) => setYm(e.target.value)}
              className="mt-1 block rounded border border-surface-border bg-surface px-2 py-1 text-sm text-white"
            />
          </label>
          <button
            type="button"
            disabled={busy || !can}
            onClick={() => void loadMonthly()}
            className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-surface hover:bg-sky-400 disabled:opacity-50"
          >
            Cargar totales
          </button>
          <form onSubmit={(e) => void csvExport(e)}>
            <button
              type="submit"
              disabled={csvBusy || !can || !/^\d{4}-\d{2}$/.test(ym)}
              className="rounded border border-emerald-500/50 bg-emerald-500/10 px-3 py-1.5 text-sm font-medium text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50"
            >
              {csvBusy ? 'Descargando…' : `CSV Excel · ${ym}`}
            </button>
          </form>
        </div>
        {monthly && (
          <p className="mt-4 text-sm text-slate-300">
            Ventas: <strong className="text-white">{monthly.totals._count}</strong> · Total{' '}
            <span className="tabular-nums text-white">{formatMoney(monthly.totals._sum.total)}</span> · Ganancia{' '}
            <span className="tabular-nums text-emerald-300">{formatMoney(monthly.totals._sum.profit)}</span> · Costo
            vendido{' '}
            <span className="tabular-nums text-slate-400">{formatMoney(monthly.totals._sum.costSold)}</span>
          </p>
        )}
      </section>
    </div>
  );
}
