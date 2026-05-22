import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { apiJson } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { formatMoney, parseColDecimal } from '../lib/money';

const PROMO_KINDS = [
  'BXGY_FREE',
  'COMBO_FIXED',
  'PERCENT_SELECTED',
  'PAY_FOR_LESS',
  'SCHEDULE_WINDOWS',
] as const;

export type PromoKind = (typeof PROMO_KINDS)[number];

function isPromoKind(s: string): s is PromoKind {
  return (PROMO_KINDS as readonly string[]).includes(s);
}

const KIND_LABELS: Record<PromoKind, string> = {
  BXGY_FREE: 'X+Y gratis (BXGY)',
  COMBO_FIXED: 'Combo precio fijo',
  PERCENT_SELECTED: 'Descuento % (ítems/cat.)',
  PAY_FOR_LESS: 'Lleva X paga Y',
  SCHEDULE_WINDOWS: 'Ventanas horario / día',
};

const WEEKDAYS = [
  { id: 0, label: 'Dom' },
  { id: 1, label: 'Lun' },
  { id: 2, label: 'Mar' },
  { id: 3, label: 'Mié' },
  { id: 4, label: 'Jue' },
  { id: 5, label: 'Vie' },
  { id: 6, label: 'Sáb' },
];

function toLocalDatetimeValue(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function parseIntGt(s: string, label: string, min = 1): number {
  const n = Number.parseInt(s.trim(), 10);
  if (!Number.isFinite(n) || n < min) throw new Error(`${label}: entero válido ≥ ${min}`);
  return n;
}

function parse_nonneg(s: string, label: string): number {
  const n = parseColDecimal(s);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${label}: número ≥ 0 (ej. precio combo 14.990,75)`);
  return n;
}

type CategoryRow = { id: string; name: string };
type ProductMini = {
  id: string;
  sku: string;
  name: string;
};

type PromotionRow = {
  id: string;
  name: string;
  description?: string | null;
  kind: string;
  priority: number;
  active: boolean;
  startsAt: string;
  endsAt: string;
  ruleJson: unknown;
};

type PromoPreviewResp = {
  subtotalCatalog: string;
  discountPromotions: string;
  applications: { promotionId: string; promotionName: string; discount: string }[];
  totalDue: string;
};

type ModalMode =
  | { state: 'closed' }
  | { state: 'create' }
  | { state: 'edit'; row: PromotionRow };

type BundleDraft = { productId: string; qty: string };

type FormDraft = {
  name: string;
  description: string;
  kind: PromoKind;
  priority: string;
  active: boolean;
  startsAtLocal: string;
  endsAtLocal: string;
  bx_anchor: string;
  bx_buy: string;
  bx_free: string;
  combo_fixed: string;
  combo_bundle: BundleDraft[];
  pct: string;
  pct_product_ids: string[];
  pct_category_ids: string[];
  pay_buy: string;
  pay_pay: string;
  pay_product_ids: string[];
  sch_percent: string;
  sch_product_ids: string[];
  sch_category_ids: string[];
  sch_weekdays: number[];
  sch_hour_start: string;
  sch_hour_end: string;
  /** BXGY / combo / pay-for-less: tope de ciclos por ticket (vacío = sin límite). */
  maxCombinationsPerSale: string;
  /** Esta promo no aplica si alguna de estas IDs ya generó descuento antes (prioridad alta primero). */
  suppressIfPromotionIds: string[];
};

function mergePromotionGuardsFromRule(rule: unknown, draft: FormDraft) {
  if (!rule || typeof rule !== 'object') return;
  const r = rule as Record<string, unknown>;
  const m = r.maxCombinationsPerSale;
  draft.maxCombinationsPerSale =
    typeof m === 'number' && Number.isFinite(m) && m >= 1
      ? String(Math.min(9999, Math.floor(m)))
      : '';
  draft.suppressIfPromotionIds = Array.isArray(r.suppressIfPromotionIds)
    ? (r.suppressIfPromotionIds as unknown[]).filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    : [];
}

function emptyForm(now: Date): FormDraft {
  const start = new Date(now.getTime() - 60 * 60 * 1000);
  const end = new Date(now.getFullYear() + 2, now.getMonth(), now.getDate());
  return {
    name: '',
    description: '',
    kind: 'BXGY_FREE',
    priority: '100',
    active: true,
    startsAtLocal: toLocalDatetimeValue(start.toISOString()),
    endsAtLocal: toLocalDatetimeValue(end.toISOString()),
    bx_anchor: '',
    bx_buy: '2',
    bx_free: '1',
    combo_fixed: '',
    combo_bundle: [{ productId: '', qty: '1' }],
    pct: '10',
    pct_product_ids: [],
    pct_category_ids: [],
    pay_buy: '5',
    pay_pay: '4',
    pay_product_ids: [],
    sch_percent: '10',
    sch_product_ids: [],
    sch_category_ids: [],
    sch_weekdays: [],
    sch_hour_start: '',
    sch_hour_end: '',
    maxCombinationsPerSale: '',
    suppressIfPromotionIds: [],
  };
}

function rowToForm(row: PromotionRow): FormDraft {
  const rule = row.ruleJson;
  let extra = emptyForm(new Date(row.startsAt));

  extra = {
    ...extra,
    name: row.name,
    description: row.description ?? '',
    kind: isPromoKind(row.kind) ? row.kind : 'BXGY_FREE',
    priority: String(row.priority),
    active: row.active,
    startsAtLocal: toLocalDatetimeValue(row.startsAt),
    endsAtLocal: toLocalDatetimeValue(row.endsAt),
  };

  if (!rule || typeof rule !== 'object') return extra;

  const r = rule as Record<string, unknown>;

  if (row.kind === 'BXGY_FREE') {
    extra.bx_anchor = typeof r.anchorProductId === 'string' ? r.anchorProductId : '';
    extra.bx_buy = String(r.buyQty ?? '2');
    extra.bx_free = String(r.freeQty ?? '1');
    mergePromotionGuardsFromRule(rule, extra);
    return extra;
  }
  if (row.kind === 'COMBO_FIXED') {
    extra.combo_fixed =
      typeof r.fixedPrice === 'number' ? String(r.fixedPrice) : String(r.fixedPrice ?? '');
    const bun = Array.isArray(r.bundle) ? r.bundle : [];
    extra.combo_bundle =
      bun.length === 0
        ? [{ productId: '', qty: '1' }]
        : (bun as { productId?: string; qty?: number }[]).map((x) => ({
            productId: x.productId ?? '',
            qty: String(x.qty ?? '1'),
          }));
    mergePromotionGuardsFromRule(rule, extra);
    return extra;
  }
  if (row.kind === 'PERCENT_SELECTED') {
    extra.pct = String(r.percent ?? '0');
    extra.pct_product_ids = Array.isArray(r.productIds)
      ? (r.productIds as unknown[]).filter((x): x is string => typeof x === 'string')
      : [];
    extra.pct_category_ids = Array.isArray(r.categoryIds)
      ? (r.categoryIds as unknown[]).filter((x): x is string => typeof x === 'string')
      : [];
    mergePromotionGuardsFromRule(rule, extra);
    return extra;
  }
  if (row.kind === 'PAY_FOR_LESS') {
    extra.pay_buy = String(r.buyQty ?? '');
    extra.pay_pay = String(r.payQty ?? '');
    extra.pay_product_ids = Array.isArray(r.productIds)
      ? (r.productIds as unknown[]).filter((x): x is string => typeof x === 'string')
      : [];
    mergePromotionGuardsFromRule(rule, extra);
    return extra;
  }
  if (row.kind === 'SCHEDULE_WINDOWS') {
    extra.sch_percent = String(r.percent ?? '10');
    extra.sch_product_ids = Array.isArray(r.productIds)
      ? (r.productIds as unknown[]).filter((x): x is string => typeof x === 'string')
      : [];
    extra.sch_category_ids = Array.isArray(r.categoryIds)
      ? (r.categoryIds as unknown[]).filter((x): x is string => typeof x === 'string')
      : [];
    extra.sch_weekdays = Array.isArray(r.weekdays)
      ? (r.weekdays as unknown[])
          .map((x) => (typeof x === 'number' ? x : Number.parseInt(String(x), 10)))
          .filter((n) => n >= 0 && n <= 6)
      : [];
    extra.sch_hour_start =
      r.hourStart !== undefined && r.hourStart !== null ? String(r.hourStart) : '';
    extra.sch_hour_end =
      r.hourEnd !== undefined && r.hourEnd !== null ? String(r.hourEnd) : '';
    mergePromotionGuardsFromRule(rule, extra);
    return extra;
  }

  mergePromotionGuardsFromRule(rule, extra);
  return extra;
}

function buildRuleJson(kind: PromoKind, f: FormDraft): Record<string, unknown> {
  switch (kind) {
    case 'BXGY_FREE': {
      const buyQty = parseIntGt(f.bx_buy, 'Compra (cantidad)');
      const freeQty = parseIntGt(f.bx_free, 'Gratis (cantidad)');
      if (!f.bx_anchor.trim()) throw new Error('Elige el producto ancla');
      return { anchorProductId: f.bx_anchor.trim(), buyQty, freeQty };
    }
    case 'COMBO_FIXED': {
      const fixedPrice = parse_nonneg(f.combo_fixed, 'Precio combo');
      const bundle = f.combo_bundle
        .filter((row) => row.productId.trim().length > 0)
        .map((row) => ({
          productId: row.productId.trim(),
          qty: parseIntGt(row.qty, 'Cantidad en combo'),
        }));
      if (bundle.length === 0) throw new Error('Añade al menos un ítem al combo');
      return { fixedPrice, bundle };
    }
    case 'PERCENT_SELECTED': {
      const percent = parse_nonneg(f.pct, 'Porcentaje');
      const out: Record<string, unknown> = { percent };
      if (f.pct_product_ids.length) out.productIds = [...f.pct_product_ids];
      if (f.pct_category_ids.length) out.categoryIds = [...f.pct_category_ids];
      if (!f.pct_product_ids.length && !f.pct_category_ids.length) {
        throw new Error('Selecciona al menos producto(s) o categoría(s)');
      }
      return out;
    }
    case 'PAY_FOR_LESS': {
      const buyQty = parseIntGt(f.pay_buy, 'Lleva (unidades)');
      const payQty = parseIntGt(f.pay_pay, 'Paga (unidades)', 0);
      if (payQty >= buyQty) throw new Error('"Paga" debe ser menor que "Lleva"');
      const out: Record<string, unknown> = { buyQty, payQty };
      if (f.pay_product_ids.length) out.productIds = [...f.pay_product_ids];
      return out;
    }
    case 'SCHEDULE_WINDOWS': {
      const percent = parse_nonneg(f.sch_percent, 'Porcentaje horario');
      const out: Record<string, unknown> = { percent };
      if (f.sch_weekdays.length) out.weekdays = [...f.sch_weekdays].sort((a, b) => a - b);
      if (f.sch_product_ids.length) out.productIds = [...f.sch_product_ids];
      if (f.sch_category_ids.length) out.categoryIds = [...f.sch_category_ids];
      const hs = f.sch_hour_start.trim();
      const he = f.sch_hour_end.trim();
      if (hs || he) {
        if (!hs || !he) throw new Error('Horario: indica hora inicio Y fin');
        const hourStart = parseColDecimal(hs);
        const hourEnd = parseColDecimal(he);
        if (!Number.isFinite(hourStart) || !Number.isFinite(hourEnd)) {
          throw new Error('Horas inválidas (usa 9 = 09:00, 14.5 = 14:30)');
        }
        out.hourStart = hourStart;
        out.hourEnd = hourEnd;
      }
      if (!f.sch_product_ids.length && !f.sch_category_ids.length) {
        throw new Error('Horario: elige producto(s) y/o categoría(s)');
      }
      return out;
    }
    default:
      throw new Error('Tipo de promo no admitido');
  }
}

export function PromotionsAdminPage() {
  const { token, activeBranchId, ready } = useAuth();
  const [promotions, setPromotions] = useState<PromotionRow[]>([]);
  const [products, setProducts] = useState<ProductMini[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalMode>({ state: 'closed' });
  const [form, setForm] = useState<FormDraft>(() => emptyForm(new Date()));

  const [previewLines, setPreviewLines] = useState<{ productId: string; qty: string }[]>([
    { productId: '', qty: '1' },
  ]);
  const [preview, setPreview] = useState<PromoPreviewResp | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);

  const reload = useCallback(async () => {
    if (!token || !activeBranchId || !ready) return;
    setBusy(true);
    setErr(null);
    try {
      const [prs, plist, cats] = await Promise.all([
        apiJson<PromotionRow[]>('/promotions', { method: 'GET' }, activeBranchId, token),
        apiJson<ProductMini[]>('/products', { method: 'GET' }, activeBranchId, token),
        apiJson<CategoryRow[]>('/categories', { method: 'GET' }, activeBranchId, token),
      ]);
      setPromotions(prs);
      setProducts(plist.map((p) => ({ id: p.id, sku: p.sku, name: p.name })));
      setCategories(cats);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [token, activeBranchId, ready]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial promos/inventario
    void reload();
  }, [reload]);

  const productOptions = useMemo(
    () => [...products].sort((a, b) => a.name.localeCompare(b.name)),
    [products],
  );

  const openCreate = () => {
    setForm(emptyForm(new Date()));
    setModal({ state: 'create' });
  };

  const openEdit = (row: PromotionRow) => {
    setForm(rowToForm(row));
    setModal({ state: 'edit', row });
  };

  const closeModal = () => setModal({ state: 'closed' });

  const submitPromotion = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!token || !activeBranchId) return;
    setErr(null);

    try {
      const ruleJson = buildRuleJson(form.kind, form);
      if (form.maxCombinationsPerSale.trim()) {
        ruleJson.maxCombinationsPerSale = parseIntGt(
          form.maxCombinationsPerSale,
          'Máx. combinaciones por venta',
          1,
        );
      }
      if (form.suppressIfPromotionIds.length) {
        const selfId = modal.state === 'edit' ? modal.row.id : null;
        const ids = form.suppressIfPromotionIds.filter((id) => id !== selfId);
        if (ids.length) ruleJson.suppressIfPromotionIds = ids;
      }

      const body = {
        name: form.name.trim(),
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
        kind: form.kind,
        priority: Number.parseInt(form.priority, 10) || 0,
        active: form.active,
        startsAt: new Date(form.startsAtLocal).toISOString(),
        endsAt: new Date(form.endsAtLocal).toISOString(),
        ruleJson,
      };

      if (modal.state === 'create') {
        await apiJson(
          '/promotions',
          {
            method: 'POST',
            body: JSON.stringify(body),
          },
          activeBranchId,
          token,
        );
      } else if (modal.state === 'edit') {
        await apiJson(
          `/promotions/${modal.row.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify(body),
          },
          activeBranchId,
          token,
        );
      }
      closeModal();
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const removeRow = async (id: string) => {
    if (!token || !activeBranchId) return;
    if (!confirm('¿Eliminar esta promoción?')) return;
    setErr(null);
    try {
      await apiJson(`/promotions/${id}`, { method: 'DELETE' }, activeBranchId, token);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const runPreview = async () => {
    if (!token || !activeBranchId) return;
    setPreviewBusy(true);
    setPreview(null);
    setErr(null);
    try {
      const lines = previewLines
        .filter((l) => l.productId.trim().length > 0)
        .map((l) => ({
          productId: l.productId.trim(),
          quantity: parse_nonneg(l.qty, 'Cantidad línea preview'),
        }));
      if (lines.length === 0) throw new Error('Añade al menos una línea con producto');
      const result = await apiJson<PromoPreviewResp>(
        '/promotions/preview',
        { method: 'POST', body: JSON.stringify({ lines }) },
        activeBranchId,
        token,
      );
      setPreview(result);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setPreviewBusy(false);
    }
  };

  const modalOpen = modal.state !== 'closed';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">Promociones</h1>
          <p className="text-sm text-slate-500">
            Gestioná promos de la sucursal activa. Las vigentes pueden aplicarse <strong>a la vez</strong>: combos,
            &quot;lleva X paga Y&quot; y gratuitos BXGY siguen primero por <strong>prioridad</strong>; después, todas las
            de <strong>% (catálogo u horario)</strong> pueden sumarse sobre cada línea (suma de % hasta 100% por
            línea — si hay más descuento, se reparte proporcional entre esas promo).
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={openCreate}
          className="rounded bg-accent px-4 py-2 text-sm font-medium text-surface hover:bg-sky-400 disabled:opacity-50"
        >
          Nueva promoción
        </button>
      </div>

      {err && (
        <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
          {err}
        </div>
      )}

      <section className="overflow-x-auto rounded border border-surface-border bg-surface-raised">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-surface-border text-slate-400">
            <tr>
              <th className="px-3 py-2">Nombre</th>
              <th className="px-3 py-2">Tipo</th>
              <th className="px-3 py-2 text-right">Prioridad</th>
              <th className="px-3 py-2">Vigencia</th>
              <th className="px-3 py-2">Estado</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-border text-slate-200">
            {busy && promotions.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                  Cargando…
                </td>
              </tr>
            ) : promotions.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                  Sin promociones para esta sede.
                </td>
              </tr>
            ) : (
              promotions.map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-2">
                    <div className="font-medium">{p.name}</div>
                    {p.description && (
                      <div className="text-xs text-slate-500">{p.description}</div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-400">
                    {isPromoKind(p.kind) ? KIND_LABELS[p.kind] : p.kind}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.priority}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-400">
                    {new Date(p.startsAt).toLocaleDateString()} →{' '}
                    {new Date(p.endsAt).toLocaleDateString()}
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded px-2 py-0.5 text-xs ${p.active ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-600/40 text-slate-400'}`}
                    >
                      {p.active ? 'Activa' : 'Off'}
                    </span>
                  </td>
                  <td className="space-x-2 whitespace-nowrap px-3 py-2 text-right">
                    <button
                      type="button"
                      className="text-accent hover:underline"
                      onClick={() => openEdit(p)}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className="text-rose-300 hover:underline"
                      onClick={() => void removeRow(p.id)}
                    >
                      Borrar
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      {/* Simulador (misma sede que arriba) */}
      <section className="rounded border border-dashed border-surface-border bg-surface-raised/80 p-4">
        <h2 className="text-sm font-semibold text-white">Simular aplicación</h2>
        <p className="mt-1 text-xs text-slate-500">
          Usá el mismo motor que la caja. Indicá líneas producto × cantidad.
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          {previewLines.map((line, idx) => (
            <div key={idx} className="flex flex-wrap gap-2">
              <select
                className="max-w-[12rem] rounded border border-surface-border bg-surface px-2 py-1 text-sm text-white"
                value={line.productId}
                onChange={(e) =>
                  setPreviewLines((xs) =>
                    xs.map((l, i) => (i === idx ? { ...l, productId: e.target.value } : l)),
                  )
                }
              >
                <option value="">— producto —</option>
                {productOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku})
                  </option>
                ))}
              </select>
              <input
                className="w-20 rounded border border-surface-border bg-surface px-2 py-1 text-sm text-white"
                placeholder="cant."
                value={line.qty}
                onChange={(e) =>
                  setPreviewLines((xs) =>
                    xs.map((l, i) => (i === idx ? { ...l, qty: e.target.value } : l)),
                  )
                }
              />
            </div>
          ))}
          <button
            type="button"
            className="rounded border border-surface-border px-2 py-1 text-xs text-slate-300 hover:bg-surface"
            onClick={() => setPreviewLines((xs) => [...xs, { productId: '', qty: '1' }])}
          >
            + línea
          </button>
          <button
            type="button"
            disabled={previewBusy}
            onClick={() => void runPreview()}
            className="rounded bg-accent/80 px-3 py-1.5 text-sm font-medium text-surface hover:bg-accent disabled:opacity-50"
          >
            Calcular preview
          </button>
          {previewBusy && <span className="text-xs text-slate-500">Calculando…</span>}
        </div>
        {preview && (
          <div className="mt-3 grid gap-1 text-sm text-slate-300">
            <div>
              Subtotal cat.: <span className="tabular-nums">{formatMoney(preview.subtotalCatalog)}</span>
            </div>
            <div>
              Desc. promos.:{' '}
              <span className="tabular-nums text-emerald-300">
                −{formatMoney(preview.discountPromotions)}
              </span>
            </div>
            <div className="font-medium text-white">
              Total estimado: <span className="tabular-nums">{formatMoney(preview.totalDue)}</span>
            </div>
            {preview.applications.length > 0 && (
              <ul className="mt-2 list-inside list-disc text-xs text-slate-400">
                {preview.applications.map((a) => (
                  <li key={a.promotionId}>
                    {a.promotionName} (−{formatMoney(a.discount)})
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {modalOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-lg border border-surface-border bg-surface p-4 shadow-xl">
            <div className="mb-4 flex justify-between gap-2">
              <h2 className="text-lg font-semibold text-white">
                {modal.state === 'create' ? 'Nueva promoción' : 'Editar promoción'}
              </h2>
              <button
                type="button"
                className="text-sm text-slate-400 hover:text-white"
                onClick={closeModal}
              >
                Cerrar
              </button>
            </div>
            <form className="space-y-4" onSubmit={(e) => void submitPromotion(e)}>
              <div>
                <label className="text-xs uppercase text-slate-500">Nombre</label>
                <input
                  required
                  minLength={2}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="mt-1 w-full rounded border border-surface-border bg-surface-raised px-2 py-1.5 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs uppercase text-slate-500">Descripción</label>
                <input
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="mt-1 w-full rounded border border-surface-border bg-surface-raised px-2 py-1.5 text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs uppercase text-slate-500">Tipo</label>
                  <select
                    value={form.kind}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        kind: isPromoKind(e.target.value)
                          ? e.target.value
                          : 'BXGY_FREE',
                      })
                    }
                    className="mt-1 w-full rounded border border-surface-border bg-surface-raised px-2 py-1.5 text-sm text-white"
                  >
                    {PROMO_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {KIND_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs uppercase text-slate-500">Prioridad (↑ primero)</label>
                  <input
                    required
                    type="number"
                    min={0}
                    step={1}
                    value={form.priority}
                    onChange={(e) => setForm({ ...form, priority: e.target.value })}
                    className="mt-1 w-full rounded border border-surface-border bg-surface-raised px-2 py-1.5 text-sm tabular-nums text-white"
                  />
                </div>
              </div>

              <div className="space-y-2 rounded border border-surface-border bg-surface-raised/50 p-3">
                <p className="text-xs font-medium text-slate-400">Condiciones extra (opcional)</p>
                <label className="block text-xs text-slate-500">
                  Tope de combinaciones o ciclos por venta (BXGY, combo fijo, X paga Y). Vacío = sin tope.
                  <input
                    type="number"
                    min={1}
                    step={1}
                    placeholder="Ej. 2"
                    value={form.maxCombinationsPerSale}
                    onChange={(e) => setForm({ ...form, maxCombinationsPerSale: e.target.value })}
                    className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-1.5 text-sm text-white"
                  />
                </label>
                <div>
                  <label className="text-xs text-slate-500">
                    No aplicar si ya descuenta otra promoción (Ctrl+clic varias). Orden y prioridad importan.
                  </label>
                  <select
                    multiple
                    size={Math.min(8, Math.max(3, promotions.length))}
                    value={form.suppressIfPromotionIds}
                    onChange={(e) => {
                      const opts = Array.from(e.target.selectedOptions).map((o) => o.value);
                      setForm({ ...form, suppressIfPromotionIds: opts });
                    }}
                    className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-1.5 text-sm text-white"
                  >
                    {promotions
                      .filter((p) => (modal.state === 'edit' ? p.id !== modal.row.id : true))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} · prio {p.priority} · {p.kind}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-300">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) => setForm({ ...form, active: e.target.checked })}
                />
                Activa
              </label>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs uppercase text-slate-500">Inicio vigencia</label>
                  <input
                    type="datetime-local"
                    required
                    value={form.startsAtLocal}
                    onChange={(e) => setForm({ ...form, startsAtLocal: e.target.value })}
                    className="mt-1 w-full rounded border border-surface-border bg-surface-raised px-2 py-1.5 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="text-xs uppercase text-slate-500">Fin vigencia</label>
                  <input
                    type="datetime-local"
                    required
                    value={form.endsAtLocal}
                    onChange={(e) => setForm({ ...form, endsAtLocal: e.target.value })}
                    className="mt-1 w-full rounded border border-surface-border bg-surface-raised px-2 py-1.5 text-sm text-white"
                  />
                </div>
              </div>

              {form.kind === 'BXGY_FREE' && (
                <div className="space-y-2 rounded border border-surface-border p-3">
                  <label className="text-xs uppercase text-slate-500">Producto ancla</label>
                  <select
                    required
                    value={form.bx_anchor}
                    onChange={(e) => setForm({ ...form, bx_anchor: e.target.value })}
                    className="w-full rounded border border-surface-border bg-surface-raised px-2 py-1.5 text-sm text-white"
                  >
                    <option value="">— elegir —</option>
                    {productOptions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-xs text-slate-500">Compra (unidades)</label>
                      <input
                        required
                        value={form.bx_buy}
                        onChange={(e) => setForm({ ...form, bx_buy: e.target.value })}
                        className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-1 text-sm tabular-nums text-white"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500">Gratis (por ciclo)</label>
                      <input
                        required
                        value={form.bx_free}
                        onChange={(e) => setForm({ ...form, bx_free: e.target.value })}
                        className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-1 text-sm tabular-nums text-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              {form.kind === 'COMBO_FIXED' && (
                <div className="space-y-2 rounded border border-surface-border p-3">
                  <label className="text-xs uppercase text-slate-500">
                    Precio fijo combo (todas las unidades)
                  </label>
                  <input
                    required
                    value={form.combo_fixed}
                    onChange={(e) => setForm({ ...form, combo_fixed: e.target.value })}
                    className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-1 text-sm tabular-nums text-white"
                  />
                  <p className="text-xs text-slate-500">
                    Lista de ítems y cantidades mínimas del bundle.
                  </p>
                  {form.combo_bundle.map((row, idx) => (
                    <div key={idx} className="flex flex-wrap gap-2">
                      <select
                        value={row.productId}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            combo_bundle: form.combo_bundle.map((r, i) =>
                              i === idx ? { ...r, productId: e.target.value } : r,
                            ),
                          })
                        }
                        className="min-w-[10rem] flex-1 rounded border border-surface-border bg-surface-raised px-2 py-1 text-sm text-white"
                      >
                        <option value="">— producto —</option>
                        {productOptions.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <input
                        className="w-20 rounded border border-surface-border bg-surface px-2 py-1 text-sm text-white"
                        value={row.qty}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            combo_bundle: form.combo_bundle.map((r, i) =>
                              i === idx ? { ...r, qty: e.target.value } : r,
                            ),
                          })
                        }
                      />
                      <button
                        type="button"
                        className="text-rose-300"
                        onClick={() =>
                          setForm({
                            ...form,
                            combo_bundle: form.combo_bundle.filter((_r, i) => i !== idx),
                          })
                        }
                      >
                        −
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="text-xs text-accent hover:underline"
                    onClick={() =>
                      setForm({
                        ...form,
                        combo_bundle: [...form.combo_bundle, { productId: '', qty: '1' }],
                      })
                    }
                  >
                    + Añadir ítem
                  </button>
                </div>
              )}

              {form.kind === 'PERCENT_SELECTED' && (
                <div className="space-y-2 rounded border border-surface-border p-3">
                  <label className="text-xs uppercase text-slate-500">% descuento</label>
                  <input
                    required
                    value={form.pct}
                    onChange={(e) => setForm({ ...form, pct: e.target.value })}
                    className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-1 text-sm tabular-nums text-white"
                  />
                  <p className="text-xs text-slate-500">Seleccioná uno o más productos:</p>
                  <div className="max-h-32 overflow-y-auto rounded border border-surface-border bg-surface p-2 text-xs">
                    {productOptions.map((p) => (
                      <label key={p.id} className="flex cursor-pointer items-center gap-2 py-1">
                        <input
                          type="checkbox"
                          checked={form.pct_product_ids.includes(p.id)}
                          onChange={(e) => {
                            const on = e.target.checked;
                            setForm({
                              ...form,
                              pct_product_ids: on
                                ? [...form.pct_product_ids, p.id]
                                : form.pct_product_ids.filter((x) => x !== p.id),
                            });
                          }}
                        />
                        <span className="text-slate-300">{p.name}</span>
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-slate-500">O categorías:</p>
                  <div className="max-h-28 overflow-y-auto rounded border border-surface-border bg-surface p-2 text-xs">
                    {categories.map((c) => (
                      <label key={c.id} className="flex cursor-pointer items-center gap-2 py-1">
                        <input
                          type="checkbox"
                          checked={form.pct_category_ids.includes(c.id)}
                          onChange={(e) => {
                            const on = e.target.checked;
                            setForm({
                              ...form,
                              pct_category_ids: on
                                ? [...form.pct_category_ids, c.id]
                                : form.pct_category_ids.filter((x) => x !== c.id),
                            });
                          }}
                        />
                        <span className="text-slate-300">{c.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {form.kind === 'PAY_FOR_LESS' && (
                <div className="space-y-2 rounded border border-surface-border p-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-xs text-slate-500">Lleva (buyQty)</label>
                      <input
                        required
                        value={form.pay_buy}
                        onChange={(e) => setForm({ ...form, pay_buy: e.target.value })}
                        className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-1 text-sm tabular-nums text-white"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500">Paga (payQty)</label>
                      <input
                        required
                        value={form.pay_pay}
                        onChange={(e) => setForm({ ...form, pay_pay: e.target.value })}
                        className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-1 text-sm tabular-nums text-white"
                      />
                    </div>
                  </div>
                  <p className="text-xs text-slate-500">
                    Opcional: restringir a productos marcados (si no, aplica sobre todo lo que entre en promo).
                  </p>
                  <div className="max-h-32 overflow-y-auto rounded border border-surface-border bg-surface p-2 text-xs">
                    {productOptions.map((p) => (
                      <label key={p.id} className="flex cursor-pointer items-center gap-2 py-1">
                        <input
                          type="checkbox"
                          checked={form.pay_product_ids.includes(p.id)}
                          onChange={(e) => {
                            const on = e.target.checked;
                            setForm({
                              ...form,
                              pay_product_ids: on
                                ? [...form.pay_product_ids, p.id]
                                : form.pay_product_ids.filter((x) => x !== p.id),
                            });
                          }}
                        />
                        <span className="text-slate-300">{p.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {form.kind === 'SCHEDULE_WINDOWS' && (
                <div className="space-y-2 rounded border border-surface-border p-3">
                  <label className="text-xs uppercase text-slate-500">% en ventana horaria/día</label>
                  <input
                    required
                    value={form.sch_percent}
                    onChange={(e) => setForm({ ...form, sch_percent: e.target.value })}
                    className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-1 text-sm tabular-nums text-white"
                  />
                  <div className="flex flex-wrap gap-2 pt-2">
                    {WEEKDAYS.map((wd) => (
                      <label
                        key={wd.id}
                        className={`cursor-pointer rounded border px-2 py-1 text-xs ${form.sch_weekdays.includes(wd.id) ? 'border-accent bg-accent/20 text-accent' : 'border-surface-border text-slate-400'}`}
                      >
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={form.sch_weekdays.includes(wd.id)}
                          onChange={(e) => {
                            const on = e.target.checked;
                            setForm({
                              ...form,
                              sch_weekdays: on
                                ? [...form.sch_weekdays, wd.id]
                                : form.sch_weekdays.filter((x) => x !== wd.id),
                            });
                          }}
                        />
                        {wd.label}
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-slate-500">
                    Horario (opcional): horas 0–24. Ej: 9 a 13 es inicio 9 fin 13.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      placeholder="hora inicio ej. 9"
                      value={form.sch_hour_start}
                      onChange={(e) => setForm({ ...form, sch_hour_start: e.target.value })}
                      className="rounded border border-surface-border bg-surface px-2 py-1 text-sm text-white"
                    />
                    <input
                      placeholder="hora fin ej. 18"
                      value={form.sch_hour_end}
                      onChange={(e) => setForm({ ...form, sch_hour_end: e.target.value })}
                      className="rounded border border-surface-border bg-surface px-2 py-1 text-sm text-white"
                    />
                  </div>
                  <p className="text-xs text-slate-500">Productos y/o categorías elegibles:</p>
                  <div className="max-h-28 overflow-y-auto rounded border border-surface-border bg-surface p-2 text-xs">
                    {productOptions.map((p) => (
                      <label key={p.id} className="flex cursor-pointer items-center gap-2 py-1">
                        <input
                          type="checkbox"
                          checked={form.sch_product_ids.includes(p.id)}
                          onChange={(e) => {
                            const on = e.target.checked;
                            setForm({
                              ...form,
                              sch_product_ids: on
                                ? [...form.sch_product_ids, p.id]
                                : form.sch_product_ids.filter((x) => x !== p.id),
                            });
                          }}
                        />
                        <span className="text-slate-300">{p.name}</span>
                      </label>
                    ))}
                  </div>
                  <div className="max-h-24 overflow-y-auto rounded border border-surface-border bg-surface p-2 text-xs">
                    {categories.map((c) => (
                      <label key={c.id} className="flex cursor-pointer items-center gap-2 py-1">
                        <input
                          type="checkbox"
                          checked={form.sch_category_ids.includes(c.id)}
                          onChange={(e) => {
                            const on = e.target.checked;
                            setForm({
                              ...form,
                              sch_category_ids: on
                                ? [...form.sch_category_ids, c.id]
                                : form.sch_category_ids.filter((x) => x !== c.id),
                            });
                          }}
                        />
                        <span className="text-slate-300">{c.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-surface-border pt-4">
                <button
                  type="button"
                  className="rounded px-4 py-2 text-sm text-slate-400 hover:bg-surface"
                  onClick={closeModal}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded bg-accent px-4 py-2 text-sm font-medium text-surface hover:bg-sky-400"
                >
                  Guardar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
