import { useEffect, useState } from 'react';
import { apiJson } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { decimalishToNumber, formatMoney } from '../lib/money';
import { printSaleTicket, type PrintableSaleLike } from '../lib/ticket-print';

type SaleRow = {
  id: string;
  createdAt: string;
  total: unknown;
  profit: unknown;
  discountPromotions: unknown;
  manualDiscount?: unknown;
  cashier: { email: string; fullName?: string | null };
  items: Array<{
    quantity: unknown;
    lineTotal: unknown;
    product: { name: string; sku: string };
  }>;
};

export function SalesHistoryAdminPage() {
  const { token, activeBranchId, ready, branches } = useAuth();
  const [rows, setRows] = useState<SaleRow[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [printingId, setPrintingId] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !activeBranchId || !ready) return;
    let c = false;
    void (async () => {
      setBusy(true);
      setErr(null);
      try {
        const list = await apiJson<SaleRow[]>('/sales?take=100', { method: 'GET' }, activeBranchId, token);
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

  async function printTicket(s: SaleRow) {
    if (!token || !activeBranchId) return;
    setPrintingId(s.id);
    setErr(null);
    try {
      const detail = await apiJson<PrintableSaleLike & {
        cashier?: { email: string; fullName?: string | null };
      }>(`/sales/${s.id}`, { method: 'GET' }, activeBranchId, token);
      const branchName =
        branches.find((b) => b.id === activeBranchId)?.name ?? 'Sucursal';
      const cashier =
        detail.cashier?.fullName?.trim()
          ? `${detail.cashier.fullName} (${detail.cashier.email})`
          : (detail.cashier?.email ?? s.cashier.email);
      printSaleTicket({
        branchName,
        cashierLabel: cashier,
        sale: detail,
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setPrintingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-white">Historial de ventas</h1>
        <p className="text-sm text-slate-500">
          Ventas cerradas más recientes de la sede seleccionada (máx. 100 por carga).
        </p>
      </div>

      {err && (
        <p className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{err}</p>
      )}

      <div className="space-y-2">
        {busy && rows.length === 0 ? (
          <p className="text-slate-500">Cargando…</p>
        ) : rows.length === 0 ? (
          <p className="text-slate-500">Sin ventas.</p>
        ) : (
          rows.map((s) => {
            const open = expanded === s.id;
            return (
              <div key={s.id} className="rounded border border-surface-border bg-surface-raised text-sm">
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-3 text-left hover:bg-white/[0.03]"
                  onClick={() => setExpanded(open ? null : s.id)}
                >
                  <div className="min-w-0">
                    <div className="font-mono text-xs text-accent">{s.id.slice(0, 12)}…</div>
                    <div className="text-[11px] text-slate-500">
                      {new Date(s.createdAt).toLocaleString()} · {s.cashier.email}{' '}
                      {s.cashier.fullName ? `(${s.cashier.fullName})` : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 tabular-nums text-white">
                    <button
                      type="button"
                      className="rounded border border-surface-border px-2 py-1 text-[11px] text-accent hover:bg-surface disabled:opacity-50"
                      disabled={printingId === s.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        void printTicket(s);
                      }}
                    >
                      {printingId === s.id ? '…' : 'Ticket'}
                    </button>
                    <div className="text-right">
                      {formatMoney(s.total)}
                      <div className="text-xs text-emerald-300/80">gan. {formatMoney(s.profit)}</div>
                    </div>
                  </div>
                </button>
                {open && (
                  <div className="border-t border-surface-border px-3 py-2 text-xs text-slate-400">
                    <p>
                      Desc. promos −{formatMoney(s.discountPromotions)}
                      {decimalishToNumber(s.manualDiscount ?? 0) > 1e-8
                        ? ` · manual −${formatMoney(s.manualDiscount)}`
                        : ''}
                    </p>
                    <ul className="mt-2 divide-y divide-surface-border border border-surface-border bg-surface">
                      {s.items.map((it, idx) => (
                        <li key={idx} className="flex justify-between px-2 py-1">
                          <span className="text-slate-200">
                            {it.product.name}{' '}
                            <span className="text-slate-600">SKU {it.product.sku}</span>
                          </span>
                          <span className="tabular-nums">
                            ×{String(it.quantity)} · {formatMoney(it.lineTotal)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
