import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { apiJson } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { decimalishToNumber, formatMoney, moneyInputNumber, roundMoney2 } from '../lib/money';
import { ProductThumb } from '../lib/product-image';
import { printSaleTicket, type PrintableSaleLike } from '../lib/ticket-print';

const PAY_KINDS = ['CASH', 'CARD', 'TRANSFER'] as const;
type PaymentKind = (typeof PAY_KINDS)[number];

function isPaymentKind(k: string): k is PaymentKind {
  return (PAY_KINDS as readonly string[]).includes(k);
}

function newPayRow(): PaymentDraftRow {
  return { id: crypto.randomUUID(), kind: 'CASH', amount: '' };
}

function sumTolerance(a: number, b: number): boolean {
  return Math.abs(a - b) <= 0.051;
}

/** Texto estable para `<input type="number">` (punto decimal). */
function dueToInputStr(due: number): string {
  if (!Number.isFinite(due) || due <= 0) return '';
  return String(roundMoney2(due));
}

function rebalancePaymentAmounts(rows: PaymentDraftRow[], due: number): PaymentDraftRow[] {
  const n = rows.length;
  if (n === 0) return [{ ...newPayRow(), amount: dueToInputStr(due) }];
  const next = rows.map((r) => ({ ...r }));

  const d = Number.isFinite(due) ? Math.max(0, roundMoney2(due)) : 0;

  if (n === 1) {
    next[0] = {
      ...next[0],
      amount: d <= 1e-9 ? '' : dueToInputStr(d),
    };
    return next;
  }

  let sumHead = 0;
  for (let i = 0; i < n - 1; i++) sumHead += moneyInputNumber(next[i]?.amount ?? '0');
  sumHead = roundMoney2(sumHead);

  const rest = Math.max(0, roundMoney2(d - sumHead));
  next[n - 1] = {
    ...next[n - 1],
    amount: rest <= 1e-9 ? '' : dueToInputStr(rest),
  };
  return next;
}

function payRowsEquivalent(a: PaymentDraftRow[], b: PaymentDraftRow[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((r, i) => r.amount === b[i]?.amount && r.kind === b[i]?.kind && r.id === b[i]?.id);
}

type ProductLite = {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  salePrice: unknown;
  stock: unknown;
  imageUrl?: string | null;
};

type CartLine = {
  productId: string;
  name: string;
  sku: string;
  barcode: string | null;
  imageUrl: string | null;
  salePriceShow: string;
  stockQty: number;
  quantity: number;
};

type PromoPreview = {
  subtotalCatalog: string;
  discountPromotions: string;
  applications: Array<{ promotionId: string; promotionName: string; discount: string }>;
  totalDue: string;
};

type CompletedCheckout = PrintableSaleLike & {
  cashier?: { email: string; fullName?: string | null };
};

type PaymentDraftRow = { id: string; kind: PaymentKind; amount: string };

type CashShiftRow = {
  id: string;
  openedAt: string;
  openingFloatCash: unknown;
  openedBy: { email: string; fullName: string | null };
};

function normalizeScanCode(raw: string): string {
  return raw.trim().replace(/[\r\n\t]/g, '');
}

/** Coincidencia de código de barras tolerando ceros a la izquierda (EAN/UPC). */
function barcodesMatch(stored: string | null | undefined, query: string): boolean {
  if (!stored) return false;
  const a = normalizeScanCode(stored);
  const b = normalizeScanCode(query);
  if (!a || !b) return false;
  if (a === b) return true;
  const strip = (s: string) => s.replace(/^0+/, '') || '0';
  return strip(a) === strip(b);
}

function pickProductForQuery(list: ProductLite[], q: string): ProductLite | null {
  if (!list.length) return null;
  const exactBarcode = list.find((p) => barcodesMatch(p.barcode, q));
  if (exactBarcode) return exactBarcode;
  const nq = normalizeScanCode(q);
  const exactSku = list.find((p) => normalizeScanCode(p.sku) === nq);
  if (exactSku) return exactSku;
  if (list.length === 1) return list[0]!;
  return null;
}

async function fetchProductQuery(q: string, token: string, branch: string): Promise<ProductLite[]> {
  const qq = encodeURIComponent(normalizeScanCode(q));
  if (!qq) return [];
  return apiJson<ProductLite[]>(`/products?q=${qq}`, { method: 'GET' }, branch, token);
}

async function previewCart(
  lines: CartLine[],
  token: string,
  branch: string,
  excludedPromotionIds: string[],
): Promise<PromoPreview> {
  const body: Record<string, unknown> = {
    lines: lines.map((r) => ({
      productId: r.productId,
      quantity: r.quantity,
    })),
  };
  if (excludedPromotionIds.length) {
    body.excludedPromotionIds = excludedPromotionIds;
  }
  return apiJson<PromoPreview>(
    '/promotions/preview',
    { method: 'POST', body: JSON.stringify(body) },
    branch,
    token,
  );
}

function emptyPreview(): PromoPreview {
  return {
    subtotalCatalog: '0',
    discountPromotions: '0',
    applications: [],
    totalDue: '0',
  };
}

export function PosPage() {
  const { token, activeBranchId, ready, user, branches } = useAuth();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<ProductLite[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [preview, setPreview] = useState<PromoPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  /** Promociones que el cajero excluye manualmente de esta venta (mismo criterio que el POST /sales). */
  const [excludedPromotionIds, setExcludedPromotionIds] = useState<string[]>([]);
  const promoNameByIdRef = useRef<Map<string, string>>(new Map());
  const [paymentLines, setPaymentLines] = useState<PaymentDraftRow[]>([newPayRow()]);
  const [manualDiscountStr, setManualDiscountStr] = useState('0');
  const [cashReceivedStr, setCashReceivedStr] = useState('');
  const [busyPay, setBusyPay] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastCheckout, setLastCheckout] = useState<CompletedCheckout | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const queryLiveRef = useRef('');

  const [shift, setShift] = useState<CashShiftRow | null | undefined>(undefined);
  const [shiftBusy, setShiftBusy] = useState(false);
  const [openFloatStr, setOpenFloatStr] = useState('0');
  const [closeNote, setCloseNote] = useState('');
  const [shiftPanelOpen, setShiftPanelOpen] = useState(false);

  const reloadShift = useCallback(async () => {
    if (!token || !activeBranchId) {
      setShift(null);
      return;
    }
    try {
      const row = await apiJson<CashShiftRow | null>(
        '/cash-shifts/active',
        { method: 'GET' },
        activeBranchId,
        token,
      );
      setShift(row ?? null);
    } catch {
      setShift(undefined);
    }
  }, [token, activeBranchId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- cargar estado del turno al montar/cambiar ctx
    void reloadShift();
  }, [reloadShift]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = e.target instanceof HTMLElement ? e.target.tagName : '';
      const editable =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT';
      if (editable) return;

      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    }

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const addProduct = useCallback((p: ProductLite) => {
    const stock = decimalishToNumber(p.stock);
    if (!(stock > 0)) {
      setError('Sin stock para este producto');
      return;
    }
    const salePriceShow = formatMoney(decimalishToNumber(p.salePrice));
    setCart((prev) => {
      const i = prev.findIndex((x) => x.productId === p.id);
      if (i === -1) {
        return [
          ...prev,
          {
            productId: p.id,
            name: p.name,
            sku: p.sku,
            barcode: p.barcode,
            imageUrl: p.imageUrl ?? null,
            salePriceShow,
            stockQty: stock,
            quantity: 1,
          },
        ];
      }
      const next = [...prev];
      const row = next[i]!;
      const q = row.quantity + 1;
      if (q > stock) {
        setError(`Stock insuficiente: ${row.name}`);
        return prev;
      }
      next[i] = { ...row, quantity: q };
      return next;
    });
    setLastCheckout(null);
    setError(null);
  }, []);

  const addByEnter = useCallback(async (rawQuery?: string) => {
    const q = normalizeScanCode(rawQuery ?? queryLiveRef.current ?? query);
    if (!q || !token || !activeBranchId) return;
    setSearchBusy(true);
    setError(null);
    try {
      const list = await fetchProductQuery(q, token, activeBranchId);
      if (!list.length) {
        setError('Sin coincidencias');
        return;
      }
      const picked = pickProductForQuery(list, q);
      if (picked) {
        addProduct(picked);
        setHits([]);
        setQuery('');
        queryLiveRef.current = '';
        return;
      }
      setHits(list);
      setError('Varios artículos: elige uno de la lista.');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSearchBusy(false);
    }
  }, [query, token, activeBranchId, addProduct]);

  useEffect(() => {
    let cancelled = false;
    const trimmed = normalizeScanCode(query);

    const shouldSearch = !!(token && activeBranchId && trimmed);
    const delay = shouldSearch ? 260 : 0;

    const timer = window.setTimeout(() => {
      void (async () => {
        if (cancelled) return;

        if (!token || !activeBranchId || !trimmed) {
          setHits([]);
          return;
        }

        try {
          const list = await fetchProductQuery(trimmed, token, activeBranchId);

          if (!cancelled) setHits(list);
        } catch {
          /* búsqueda en vivo opcional */
        }
      })();
    }, delay);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, token, activeBranchId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!token || !ready || !activeBranchId) {
        setPreview(null);
        return;
      }
      setPreviewBusy(true);
      try {
        if (cart.length === 0) {
          if (!cancelled) {
            setError(null);
            setPreview(emptyPreview());
          }
        } else {
          const pr = await previewCart(cart, token, activeBranchId, excludedPromotionIds);
          if (!cancelled) {
            for (const a of pr.applications) {
              promoNameByIdRef.current.set(a.promotionId, a.promotionName);
            }
            setError(null);
            setPreview(pr);
          }
        }
      } catch (e) {
        if (!cancelled) {
          setPreview(null);
          setError(e instanceof Error ? e.message : String(e));
        }
      } finally {
        if (!cancelled) setPreviewBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cart, token, ready, activeBranchId, excludedPromotionIds]);

  useEffect(() => {
    if (cart.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- al vaciar carrito se limpian exclusiones
      setExcludedPromotionIds([]);
    }
  }, [cart.length]);

  function changeQty(productId: string, raw: number) {
    const q = Number(raw);
    setCart((prev) =>
      prev
        .map((row) => {
          if (row.productId !== productId) return row;
          if (!Number.isFinite(q)) return row;
          if (q <= 0) return null;
          const qty = Math.min(q, row.stockQty);
          if (!(qty >= 1e-6)) return row;
          return { ...row, quantity: qty };
        })
        .filter((x): x is CartLine => x != null),
    );
    setLastCheckout(null);
    setError(null);
  }

  function removeLine(productId: string) {
    setCart((prev) => prev.filter((row) => row.productId !== productId));
    setLastCheckout(null);
    setError(null);
  }

  const showPreview = preview ?? emptyPreview();
  const totalDueNum = roundMoney2(showPreview.totalDue);

  const { cappedManualNum, amountDueNum } = useMemo(() => {
    const rawM = moneyInputNumber(manualDiscountStr || '0');
    const cappedManual = roundMoney2(Math.min(Math.max(rawM, 0), totalDueNum));
    const due = Math.max(0, roundMoney2(totalDueNum - cappedManual));
    return { cappedManualNum: cappedManual, amountDueNum: due };
  }, [manualDiscountStr, totalDueNum]);

  const normalizedPayments = useMemo(() => {
    return paymentLines
      .map((r) => ({
        kind: r.kind,
        amount: moneyInputNumber(r.amount || '0'),
      }))
      .filter((x) => x.amount > 0);
  }, [paymentLines]);

  const paySumNum = normalizedPayments.reduce((a, x) => a + x.amount, 0);

  const paymentHeadAmtSig =
    paymentLines.length <= 1 ? '_' : paymentLines.slice(0, -1).map((r) => r.amount).join('\u001f');

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- igualar líneas al total/saldo en modo mixto
    setPaymentLines((prev) => {
      const neu = rebalancePaymentAmounts(prev, amountDueNum);
      return payRowsEquivalent(prev, neu) ? prev : neu;
    });
  }, [amountDueNum, paymentLines.length, paymentHeadAmtSig]);

  function addPaymentLine() {
    setPaymentLines((prev) => {
      if (prev.length === 1 && amountDueNum > 1e-6) {
        return [{ ...prev[0], amount: '' }, newPayRow()];
      }
      return [...prev, newPayRow()];
    });
  }

  const showChangeRow =
    normalizedPayments.length === 1 &&
    normalizedPayments[0]!.kind === 'CASH' &&
    moneyInputNumber(cashReceivedStr || '0') >= amountDueNum &&
    amountDueNum > 0;

  const suggestedChangeNum = showChangeRow
    ? moneyInputNumber(cashReceivedStr || '0') - amountDueNum
    : 0;

  async function openShiftDo() {
    if (!token || !activeBranchId) return;
    setShiftBusy(true);
    setError(null);
    try {
      await apiJson(
        '/cash-shifts/open',
        {
          method: 'POST',
          body: JSON.stringify({
            openingFloatCash: moneyInputNumber(openFloatStr || '0'),
          }),
        },
        activeBranchId,
        token,
      );
      setShiftPanelOpen(false);
      await reloadShift();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setShiftBusy(false);
    }
  }

  async function closeShiftDo() {
    if (!token || !activeBranchId) return;
    setShiftBusy(true);
    setError(null);
    try {
      await apiJson(
        '/cash-shifts/close',
        {
          method: 'POST',
          body: JSON.stringify({ closingNote: closeNote.trim() || undefined }),
        },
        activeBranchId,
        token,
      );
      setCloseNote('');
      setShiftPanelOpen(false);
      await reloadShift();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setShiftBusy(false);
    }
  }

  async function handlePay(e: FormEvent) {
    e.preventDefault();
    if (!token || !activeBranchId || !preview || cart.length === 0 || busyPay) return;

    setBusyPay(true);
    setError(null);
    try {
      if (!(amountDueNum >= 0)) {
        setError('Total inválido');
        return;
      }
      if (amountDueNum > 1e-6 && normalizedPayments.length === 0) {
        setError('Indica al menos una línea de pago');
        return;
      }
      if (amountDueNum > 1e-6 && !sumTolerance(paySumNum, amountDueNum)) {
        setError(
          `Los importes (${formatMoney(paySumNum)}) deben igualar lo debido (${formatMoney(amountDueNum)})`,
        );
        return;
      }
      const body: Record<string, unknown> = {
        lines: cart.map((c) => ({ productId: c.productId, quantity: c.quantity })),
        payments: normalizedPayments.map((x) => ({
          kind: x.kind,
          amount: Number(x.amount.toFixed(2)),
        })),
      };
      if (cappedManualNum > 1e-8) body.manualDiscount = Number(cappedManualNum.toFixed(2));
      if (excludedPromotionIds.length > 0) body.excludedPromotionIds = excludedPromotionIds;

      const sale = await apiJson<CompletedCheckout>(
        '/sales',
        {
          method: 'POST',
          body: JSON.stringify(body),
        },
        activeBranchId,
        token,
      );
      setLastCheckout(sale);
      setCart([]);
      setQuery('');
      queryLiveRef.current = '';
      setHits([]);
      setPaymentLines([newPayRow()]);
      setManualDiscountStr('0');
      setCashReceivedStr('');
      await reloadShift();
      searchRef.current?.focus();
    } catch (payErr) {
      setError(payErr instanceof Error ? payErr.message : String(payErr));
    } finally {
      setBusyPay(false);
    }
  }

  if (!activeBranchId) {
    return (
      <p className="text-slate-400">
        Esperando sucursal activa (<code className="text-sky-400">X-Branch-Id</code>).
      </p>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr,minmax(300px,360px)]">
      <section className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-xl font-semibold text-white">Punto de venta</h1>
          <button
            type="button"
            className="text-xs text-accent hover:underline"
            onClick={() => setShiftPanelOpen((o) => !o)}
          >
            Turno caja ▾
          </button>
        </div>

        {shiftPanelOpen && (
          <div className="rounded border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-slate-300">
            {shift === undefined ? (
              <p className="text-slate-500">Consultando turno…</p>
            ) : shift === null ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-amber-200">No hay turno abierto para esta sede.</span>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  className="w-24 rounded border border-surface-border bg-surface px-2 py-1 text-white"
                  value={openFloatStr}
                  onChange={(e) => setOpenFloatStr(e.target.value)}
                  title="Arrastre efectivo inicial"
                />
                <button
                  type="button"
                  disabled={shiftBusy || !token}
                  className="rounded bg-emerald-600 px-3 py-1 font-medium text-white disabled:opacity-50"
                  onClick={() => void openShiftDo()}
                >
                  Abrir turno
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  Abierto desde <strong>{new Date(shift.openedAt).toLocaleString()}</strong> ({shift.openedBy.email})

                  {' ·'}

                  Cajón base{' '}

                  <span className="tabular-nums">{formatMoney(shift.openingFloatCash)}</span>

                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    placeholder="Nota de cierre (opc.)"
                    className="min-w-[10rem] flex-1 rounded border border-surface-border bg-surface px-2 py-1 text-[11px] text-white"
                    value={closeNote}
                    onChange={(e) => setCloseNote(e.target.value)}
                  />
                  <button
                    type="button"
                    disabled={shiftBusy}
                    className="rounded bg-rose-600/90 px-3 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
                    onClick={() => void closeShiftDo()}
                  >
                    Cerrar turno
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <form
          className="flex flex-wrap gap-2"
          onSubmit={(ev) => {
            ev.preventDefault();
            void addByEnter();
          }}
        >
          <input
            ref={searchRef}
            placeholder="SKU, código de barras o nombre"
            autoComplete="off"
            className="min-w-[200px] flex-1 rounded border border-surface-border bg-surface-raised px-3 py-2 text-white placeholder:text-slate-600 focus:border-accent focus:outline-none"
            value={query}
            onChange={(e) => {
              const v = normalizeScanCode(e.target.value);
              queryLiveRef.current = v;
              setQuery(v);
            }}
          />
          <button
            type="submit"
            disabled={searchBusy}
            className="rounded bg-slate-600 px-4 py-2 text-sm font-medium text-white hover:bg-slate-500 disabled:opacity-50"
          >
            Añadir
          </button>
        </form>
        <p className="text-[11px] text-slate-600">
          Lector HID: enfoca el buscador. Atajo <kbd className="rounded border px-1">/</kbd> enfoca cuando no hay foco en
          un campo.
        </p>
        {hits.length > 0 && (
          <ul className="max-h-56 overflow-auto rounded border border-surface-border bg-surface-raised text-sm">
            {hits.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-white/5"
                  onClick={() => {
                    addProduct(p);
                    setQuery('');
                    queryLiveRef.current = '';
                    setHits([]);
                    setError(null);
                  }}
                >
                  <ProductThumb imageUrl={p.imageUrl} alt={p.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-slate-200">{p.name}</div>
                    <div className="text-[11px] text-slate-500">
                      SKU {p.sku}
                      {p.barcode ? ` · Cód. ${p.barcode}` : ''}
                    </div>
                  </div>
                  <span className="shrink-0 tabular-nums text-slate-300">{formatMoney(p.salePrice)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="overflow-auto rounded-lg border border-surface-border">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-surface-raised text-xs uppercase text-slate-500">
              <tr>
                <th className="w-14 px-2 py-2" />
                <th className="px-3 py-2">Artículo</th>
                <th className="w-28 px-2 py-2">P. unit.</th>
                <th className="w-36 px-2 py-2">Cant.</th>
                <th className="w-10 px-2 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {!cart.length && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-slate-500">
                    Carrito vacío
                  </td>
                </tr>
              )}
              {cart.map((line) => (
                <tr key={line.productId} className="bg-surface">
                  <td className="px-2 py-2">
                    <ProductThumb imageUrl={line.imageUrl} alt={line.name} size="md" />
                  </td>
                  <td className="px-3 py-2">
                    <div className="font-medium text-slate-100">{line.name}</div>
                    <div className="text-[11px] text-slate-500">SKU {line.sku}</div>
                    <div className="text-[11px] text-slate-500">
                      Cód. barras {line.barcode ?? '—'}
                    </div>
                  </td>
                  <td className="px-2 py-2 tabular-nums text-slate-400">{line.salePriceShow}</td>
                  <td className="px-2 py-2">
                    <input
                      type="number"
                      step="any"
                      min={0}
                      max={line.stockQty}
                      value={line.quantity}
                      onChange={(e) => changeQty(line.productId, Number(e.target.value))}
                      className="w-full rounded border border-surface-border bg-surface-raised px-2 py-1 text-white"
                    />
                    <div className="mt-1 text-[10px] text-slate-600">st. {line.stockQty}</div>
                  </td>
                  <td className="px-2 py-2 text-right">
                    <button
                      type="button"
                      className="text-rose-400 hover:text-rose-300"
                      onClick={() => removeLine(line.productId)}
                      aria-label="Quitar"
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <aside className="space-y-4 rounded-lg border border-surface-border bg-surface-raised p-4 lg:sticky lg:top-4 lg:self-start">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-white">Totales</span>
          {previewBusy && <span className="text-xs text-slate-500">Calculando…</span>}
        </div>
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between text-slate-400">
            <dt>Catálogo</dt>
            <dd className="tabular-nums">{formatMoney(showPreview.subtotalCatalog)}</dd>
          </div>
          <div className="flex justify-between text-emerald-300/90">
            <dt>Desc. promos</dt>
            <dd className="tabular-nums">−{formatMoney(showPreview.discountPromotions)}</dd>
          </div>
        </dl>
        {showPreview.applications.length > 0 && (
          <ul className="space-y-1 border-t border-surface-border pt-2 text-[11px] text-slate-500">
            {showPreview.applications.map((a) => (
              <li key={a.promotionId} className="flex flex-wrap items-center justify-between gap-1">
                <span>
                  {a.promotionName}: −{formatMoney(a.discount)}
                </span>
                <button
                  type="button"
                  title="No aplicar esta promo en esta venta"
                  className="shrink-0 text-amber-400 hover:underline"
                  onClick={() => {
                    promoNameByIdRef.current.set(a.promotionId, a.promotionName);
                    setExcludedPromotionIds((prev) =>
                      prev.includes(a.promotionId) ? prev : [...prev, a.promotionId],
                    );
                  }}
                >
                  Quitar
                </button>
              </li>
            ))}
          </ul>
        )}
        {excludedPromotionIds.length > 0 && (
          <div className="border-t border-amber-900/30 pt-2 text-[10px] text-amber-200/90">
            <p className="mb-1 font-medium text-amber-100/90">Promos excluidas en esta venta</p>
            <ul className="flex flex-wrap gap-1.5">
              {excludedPromotionIds.map((id) => (
                <li
                  key={id}
                  className="flex items-center gap-1 rounded-full border border-amber-700/50 bg-amber-950/40 px-2 py-0.5"
                >
                  <span>{promoNameByIdRef.current.get(id) ?? id}</span>
                  <button
                    type="button"
                    className="text-sky-300 hover:underline"
                    title="Volver a permitir esta promo si aplica"
                    onClick={() => setExcludedPromotionIds((xs) => xs.filter((x) => x !== id))}
                  >
                    ↩
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="space-y-2 border-t border-surface-border pt-3">
          <label className="block text-[11px] text-slate-500">
            Descuento manual (no promos); máximo = lo pendiente después de promos
            <input
              type="number"
              min={0}
              step={0.01}
              value={manualDiscountStr}
              onChange={(e) => setManualDiscountStr(e.target.value)}
              className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-1 text-sm tabular-nums text-white"
            />
          </label>
          <div className="flex justify-between text-lg font-semibold text-white">
            <span>Total a cobrar</span>
            <span className="tabular-nums">{formatMoney(amountDueNum)}</span>
          </div>
        </div>

        <form className="space-y-3 border-t border-surface-border pt-4" onSubmit={(e) => void handlePay(e)}>
          <div className="flex items-center justify-between text-xs uppercase text-slate-500">
            <span>Pagos (mixtos)</span>
            <button
              type="button"
              className="font-normal lowercase text-accent"
              onClick={() => setPaymentLines([{ ...newPayRow(), amount: dueToInputStr(amountDueNum) }])}
            >
              Un solo medio: efectivo con el total
            </button>
          </div>
          <p className="text-[10px] leading-snug text-slate-500">
            Con una línea, el importe coincide con el total automáticamente. Con más líneas podés cargar cada método;
            la <strong className="text-slate-400">última línea</strong> muestra solo el saldo que falta (no editable).
          </p>
          {paymentLines.map((line, idx) => {
            const isLastAutoLocked = paymentLines.length > 1 && idx === paymentLines.length - 1;
            return (
            <div key={line.id} className="flex flex-wrap gap-2">
              <select
                className="min-w-[6rem] flex-1 rounded border border-surface-border bg-surface px-2 py-1.5 text-sm text-white"
                value={line.kind}
                onChange={(e) => {
                  const v = e.target.value;
                  if (!isPaymentKind(v)) return;
                  setPaymentLines((rows) =>
                    rows.map((r, i) => (i === idx ? { ...r, kind: v } : r)),
                  );
                }}
              >
                <option value="CASH">Efectivo</option>
                <option value="CARD">Tarjeta</option>
                <option value="TRANSFER">Transferencia</option>
              </select>
              <input
                type="number"
                step={0.01}
                min={0}
                placeholder={isLastAutoLocked ? 'Saldo' : 'monto'}
                readOnly={isLastAutoLocked}
                title={
                  isLastAutoLocked ? 'Calculado para completar hasta el total a cobrar' : 'Importe con este medio'
                }
                className={`w-28 rounded border border-surface-border px-2 py-1.5 text-sm tabular-nums text-white ${
                  isLastAutoLocked ? 'cursor-default bg-slate-700/35' : 'bg-surface'
                }`}
                value={line.amount}
                onChange={(e) => {
                  if (isLastAutoLocked) return;
                  setPaymentLines((rows) =>
                    rows.map((r, i) => (i === idx ? { ...r, amount: e.target.value } : r)),
                  );
                }}
              />
              <button
                type="button"
                className="text-rose-400"
                aria-label="Quitar línea de pago"
                onClick={() =>
                  setPaymentLines((rows) =>
                    rows.length <= 1 ? rows : rows.filter((_r, i) => i !== idx),
                  )
                }
              >
                −
              </button>
            </div>
            );
          })}
          <button
            type="button"
            className="text-xs text-accent hover:underline"
            onClick={addPaymentLine}
          >
            + Añadir forma de pago
          </button>

          {showChangeRow && suggestedChangeNum > 1e-8 && (
            <p className="text-sm text-emerald-200">
              Vuelto sugerido{' '}

              <span className="font-semibold tabular-nums">{formatMoney(suggestedChangeNum)}</span>

              {' '}

              (recibiste {formatMoney(cashReceivedStr)} y el cobro efectivo cargado debe ser exactamente{' '}

              <span className="tabular-nums">{formatMoney(amountDueNum)}</span>

              )
            </p>
          )}
          {(normalizedPayments.length === 1 && normalizedPayments[0]!.kind === 'CASH') ||
          (normalizedPayments.length === 0 &&
            paymentLines.length === 1 &&
            paymentLines[0]!.kind === 'CASH') ? (
            <label className="block text-[11px] text-slate-500">
              Recibido (solo ayuda para el vuelto; el POST sigue usando los montos de arriba)
              <input
                type="number"
                step={0.01}
                min={0}
                value={cashReceivedStr}
                onChange={(e) => setCashReceivedStr(e.target.value)}
                className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-1 text-sm text-white"
              />
            </label>
          ) : null}

          <p className="text-[10px] text-slate-600">
            Suma cargada{' '}

            <span className="tabular-nums">{formatMoney(paySumNum)}</span>{' '}

            · debe coincidir con {formatMoney(amountDueNum)}
          </p>

          <button
            type="submit"
            disabled={busyPay || previewBusy || !cart.length || amountDueNum <= 0}
            className="w-full rounded bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            Cobrar
          </button>
        </form>

        {error && <p className="rounded bg-rose-500/15 px-2 py-1 text-xs text-rose-200">{error}</p>}

        {lastCheckout && (
          <div className="space-y-2 rounded border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-100">
            <div>
              <strong>Venta registrada.</strong>{' '}
              <code>{lastCheckout.id.slice(0, 8)}</code>
              {' — Total '}
              <span className="tabular-nums">{formatMoney(lastCheckout.total)}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="rounded border border-emerald-400/50 px-3 py-1 text-xs font-medium text-emerald-100 hover:bg-emerald-500/20"
                onClick={() => {
                  const branchName =
                    branches.find((b) => b.id === activeBranchId)?.name ?? 'Sucursal';
                  const cashier =
                    lastCheckout.cashier?.fullName?.trim()
                      ? `${lastCheckout.cashier.fullName} (${lastCheckout.cashier.email})`
                      : (lastCheckout.cashier?.email ?? user?.email ?? '—');
                  printSaleTicket({
                    branchName,
                    cashierLabel: cashier,
                    sale: lastCheckout,
                  });
                }}
              >
                Imprimir ticket
              </button>
              <span className="text-[11px] text-emerald-200/70">
                Se abrirá una ventana y el navegador enviará a imprimir.
              </span>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
