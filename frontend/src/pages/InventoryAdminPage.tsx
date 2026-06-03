import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { apiJson, deleteProductImage, uploadProductImage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { formatDecimalCo, formatMoney, parseColDecimal } from '../lib/money';
import { ProductThumb, productImageSrc } from '../lib/product-image';

const UNITS = ['UNIT', 'KG', 'LITER', 'PACK', 'BOX'] as const;
type ProductUnit = (typeof UNITS)[number];

function isUnit(u: string): u is ProductUnit {
  return (UNITS as readonly string[]).includes(u);
}

type CategoryRow = { id: string; name: string };
type ProductAdmin = {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  salePrice: unknown;
  costPrice: unknown;
  stock: unknown;
  unit: string;
  brand: string | null;
  imageUrl?: string | null;
  categoryId: string | null;
  category?: { id: string; name: string } | null;
  active: boolean;
  minStock: unknown;
};
type SheetState = null | { mode: 'create' } | { mode: 'edit'; row: ProductAdmin };

/** Tipos admitidos por `POST /inventory/movements` (no usar OUT_SALE: lo reserva el POS). */
const MOV_ADMIN = ['IN_PURCHASE', 'IN_ADJUSTMENT', 'OUT_ADJUSTMENT', 'OUT_WASTE'] as const;

type MovAdminType = (typeof MOV_ADMIN)[number];

function isMovAdmin(t: string): t is MovAdminType {
  return (MOV_ADMIN as readonly string[]).includes(t);
}

function movTypeLabel(t: string): string {
  const map: Record<string, string> = {
    IN_PURCHASE: 'Entrada — compra',
    IN_ADJUSTMENT: 'Entrada — ajuste',
    OUT_ADJUSTMENT: 'Salida — ajuste',
    OUT_WASTE: 'Salida — merma',
    OUT_SALE: 'Salida venta (POS)',
  };
  return map[t] ?? t;
}

type MovementRow = {
  id: string;
  createdAt: string;
  type: string;
  quantity: unknown;
  movementCostTotal?: unknown;
  note?: string | null;
  reference?: string | null;
  productId: string;
  product?: { name: string; sku: string } | null;
};

type InvestmentProductRow = {
  productId: string;
  sku: string;
  name: string;
  active: boolean;
  stock: string;
  unitCostPrice: string;
  lineTotalCostValue: string;
};

type InvestmentResponse = {
  branchId: string;
  totalInvestmentCost: string;
  products: InvestmentProductRow[];
};

type MovForm = {
  productId: string;
  type: MovAdminType;
  quantity: string;
  /** Solo para entrada por compra: costo total facturado del lote que entra. */
  purchaseCostTotal: string;
  note: string;
  reference: string;
};

function emptyMov(): MovForm {
  return {
    productId: '',
    type: 'IN_PURCHASE',
    quantity: '',
    purchaseCostTotal: '',
    note: '',
    reference: '',
  };
}

function productsQuery(includeInactive: boolean, q: string): string {
  const p = new URLSearchParams();
  const t = q.trim();
  if (t) p.set('q', t);
  if (includeInactive) p.set('includeInactive', '1');
  const s = p.toString();
  return s ? `?${s}` : '';
}

type FormFields = {
  sku: string;
  barcode: string;
  name: string;
  salePrice: string;
  costPrice: string;
  stock: string;
  minStock: string;
  unit: ProductUnit;
  categoryId: string;
  brand: string;
  active: boolean;
};

function emptyForm(): FormFields {
  return {
    sku: '',
    barcode: '',
    name: '',
    salePrice: '0',
    costPrice: '0',
    stock: '0',
    minStock: '0',
    unit: 'UNIT',
    categoryId: '',
    brand: '',
    active: true,
  };
}

function rowToForm(p: ProductAdmin): FormFields {
  const uParsed: ProductUnit = isUnit(p.unit) ? p.unit : 'UNIT';
  return {
    sku: p.sku,
    barcode: p.barcode ?? '',
    name: p.name,
    salePrice: String(p.salePrice ?? '0'),
    costPrice: String(p.costPrice ?? '0'),
    stock: String(p.stock ?? '0'),
    minStock: String(p.minStock ?? '0'),
    unit: uParsed,
    categoryId: p.categoryId ?? '',
    brand: p.brand ?? '',
    active: p.active,
  };
}

function parseNum(s: string, label: string): number {
  const n = parseColDecimal(s);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${label}: número inválido (usa miles con punto y decimales con coma, ej. 12.500,75)`);
  return n;
}

export function InventoryAdminPage() {
  const { token, activeBranchId, ready } = useAuth();
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [products, setProducts] = useState<ProductAdmin[]>([]);
  const [prodQuery, setProdQuery] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [newCat, setNewCat] = useState('');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [renameBuf, setRenameBuf] = useState('');
  const [sheet, setSheet] = useState<SheetState>(null);
  const [form, setForm] = useState<FormFields>(emptyForm());
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [lowStockRows, setLowStockRows] = useState<ProductAdmin[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [movementFilterProductId, setMovementFilterProductId] = useState('');
  const [movementModal, setMovementModal] = useState(false);
  const [pickProducts, setPickProducts] = useState<ProductAdmin[]>([]);
  const [movForm, setMovForm] = useState<MovForm>(emptyMov());
  const [investment, setInvestment] = useState<InvestmentResponse | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(prodQuery.trim()), 280);
    return () => clearTimeout(t);
  }, [prodQuery]);

  const reloadAll = useCallback(async () => {
    if (!token || !activeBranchId || !ready) return;
    setBusy(true);
    setErr(null);
    try {
      const pq = productsQuery(includeInactive, debouncedQ);
      const movQs =
        movementFilterProductId.trim().length > 0
          ? `?productId=${encodeURIComponent(movementFilterProductId.trim())}`
          : '';
      const [cats, prs, lows, hist, inv] = await Promise.all([
        apiJson<CategoryRow[]>('/categories', { method: 'GET' }, activeBranchId, token),
        apiJson<ProductAdmin[]>(
          `/products${pq}`,
          { method: 'GET' },
          activeBranchId,
          token,
        ),
        apiJson<ProductAdmin[]>('/inventory/low-stock', { method: 'GET' }, activeBranchId, token),
        apiJson<MovementRow[]>(
          `/inventory/movements${movQs}`,
          { method: 'GET' },
          activeBranchId,
          token,
        ),
        apiJson<InvestmentResponse>('/inventory/investment', { method: 'GET' }, activeBranchId, token),
      ]);
      setCategories(cats);
      setProducts(prs);
      setLowStockRows(lows);
      setMovements(hist);
      setInvestment(inv);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [
    token,
    activeBranchId,
    ready,
    debouncedQ,
    includeInactive,
    movementFilterProductId,
  ]);

  async function loadPickerCatalog() {
    if (!token || !activeBranchId) return;
    try {
      const rows = await apiJson<ProductAdmin[]>(
        '/products?includeInactive=1',
        { method: 'GET' },
        activeBranchId,
        token,
      );
      setPickProducts(rows);
    } catch {
      setPickProducts(products);
    }
  }

  function openMovementModal(prefillProductId?: string) {
    setMovementModal(true);
    setMovForm(
      prefillProductId ? { ...emptyMov(), productId: prefillProductId } : emptyMov(),
    );
    void loadPickerCatalog();
  }

  async function submitMovement(ev: FormEvent) {
    ev.preventDefault();
    if (!token || !activeBranchId) return;
    const pid = movForm.productId.trim();
    if (!pid) {
      setErr('Elige un producto.');
      return;
    }
    setErr(null);
    try {
      const qty = parseNum(movForm.quantity, 'Cantidad');
      if (!(qty > 0)) throw new Error('La cantidad debe ser mayor que cero');
      const note = movForm.note.trim();
      const ref = movForm.reference.trim();
      const body: Record<string, unknown> = {
        productId: pid,
        type: movForm.type,
        quantity: qty,
      };
      if (movForm.type === 'IN_PURCHASE') {
        body.purchaseCostTotal = parseNum(
          movForm.purchaseCostTotal,
          'Costo total de la compra',
        );
      }
      if (note) body.note = note;
      if (ref) body.reference = ref;

      await apiJson(
        '/inventory/movements',
        { method: 'POST', body: JSON.stringify(body) },
        activeBranchId,
        token,
      );
      setMovementModal(false);
      setMovForm(emptyMov());
      await reloadAll();
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    }
  }

  const movementFilterOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of products) m.set(p.id, `${p.name} (${p.sku})`);
    for (const mv of movements) {
      if (mv.product && !m.has(mv.productId))
        m.set(mv.productId, `${mv.product.name} (${mv.product.sku})`);
    }
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [products, movements]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        await new Promise<void>((r) => setTimeout(r, 0));
        if (cancelled) return;
        await reloadAll();
      })();
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [reloadAll]);

  function resetImageState(existingUrl?: string | null) {
    setImageFile(null);
    setRemoveImage(false);
    setImagePreview(productImageSrc(existingUrl ?? null));
  }

  function openProductSheet(next: Exclude<SheetState, null>) {
    setMovementModal(false);
    setSheet(next);
    if (next.mode === 'create') {
      resetImageState(null);
    } else {
      resetImageState(next.row.imageUrl);
    }
  }



  async function submitCategory(e?: FormEvent) {
    e?.preventDefault();
    if (!token || !activeBranchId) return;
    const n = newCat.trim();
    if (!n) return;
    setErr(null);
    try {
      await apiJson(
        '/categories',
        { method: 'POST', body: JSON.stringify({ name: n }) },
        activeBranchId,
        token,
      );
      setNewCat('');
      await reloadAll();
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    }
  }

  async function deleteCategory(id: string) {
    if (!token || !activeBranchId) return;
    if (
      !window.confirm(
        '¿Eliminar esta categoría? Los productos quedarán sin categoría (campo opcional).',
      )
    )
      return;
    setErr(null);
    try {
      await apiJson(`/categories/${id}`, { method: 'DELETE' }, activeBranchId, token);
      setEditingCatId(null);
      await reloadAll();
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    }
  }

  async function saveRename(id: string) {
    if (!token || !activeBranchId) return;
    const name = renameBuf.trim();
    if (!name) return;
    setErr(null);
    try {
      await apiJson(
        `/categories/${id}`,
        { method: 'PATCH', body: JSON.stringify({ name }) },
        activeBranchId,
        token,
      );
      setEditingCatId(null);
      await reloadAll();
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    }
  }

  async function submitProduct(ev: FormEvent) {
    ev.preventDefault();
    if (!token || !activeBranchId || !sheet) return;
    setErr(null);
    try {
      const sku = form.sku.trim();
      const name = form.name.trim();
      if (!sku) throw new Error('SKU obligatorio');
      if (!name) throw new Error('Nombre obligatorio');
      const bc = form.barcode.trim();
      const bid = form.brand.trim();
      const cat = form.categoryId.trim();
      const body: Record<string, unknown> = {
        sku,
        name,
        salePrice: parseNum(form.salePrice, 'Precio venta'),
        costPrice: parseNum(form.costPrice, 'Costo'),
        stock: parseNum(form.stock, 'Stock'),
        unit: form.unit,
        minStock: parseNum(form.minStock, 'Stock mín'),
        active: form.active,
      };
      if (sheet.mode === 'create') {
        if (bc) body.barcode = bc;
        if (bid) body.brand = bid;
        if (cat) body.categoryId = cat;
        const created = await apiJson<{ id: string }>(
          '/products',
          { method: 'POST', body: JSON.stringify(body) },
          activeBranchId,
          token,
        );
        if (imageFile) {
          await uploadProductImage(created.id, imageFile, activeBranchId, token);
        }
      } else {
        body.barcode = bc || null;
        body.brand = bid || null;
        body.categoryId = cat || null;
        await apiJson(
          `/products/${sheet.row.id}`,
          { method: 'PATCH', body: JSON.stringify(body) },
          activeBranchId,
          token,
        );
        if (removeImage && sheet.row.imageUrl) {
          await deleteProductImage(sheet.row.id, activeBranchId, token);
        } else if (imageFile) {
          await uploadProductImage(sheet.row.id, imageFile, activeBranchId, token);
        }
      }
      setSheet(null);
      await reloadAll();
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    }
  }

  async function deactivateProduct(id: string, nameLabel: string) {
    if (!token || !activeBranchId) return;
    if (!window.confirm(`¿Desactivar producto? ${nameLabel}`)) return;
    setErr(null);
    try {
      await apiJson(`/products/${id}`, { method: 'DELETE' }, activeBranchId, token);
      await reloadAll();
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    }
  }

  async function reactivateProduct(id: string) {
    if (!token || !activeBranchId) return;
    setErr(null);
    try {
      await apiJson(
        `/products/${id}`,
        { method: 'PATCH', body: JSON.stringify({ active: true }) },
        activeBranchId,
        token,
      );
      await reloadAll();
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    }
  }

  const categoryOpts = useMemo(
    () => categories.map((c) => ({ value: c.id, label: c.name })),
    [categories],
  );

  if (!activeBranchId) {
    return (
      <p className="text-slate-400">
        Elige sede (<code className="text-sky-400">X-Branch-Id</code>) para administrar inventario.
      </p>
    );
  }

  return (
    <div className="space-y-10">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">Inventario</h1>
          <p className="mt-1 text-sm text-slate-500">
            Categorías, stock, alertas en mínimos y movimientos de la sede activa (API{' '}
            <code className="text-slate-500">/inventory</code>).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy || !!sheet}
            className="rounded bg-amber-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-amber-500 disabled:opacity-40"
            onClick={() => openMovementModal()}
          >
            Registrar movimiento
          </button>
          <button
            type="button"
            disabled={busy}
            className="rounded border border-surface-border px-3 py-1.5 text-sm text-slate-300 hover:bg-white/5 disabled:opacity-50"
            onClick={() => void reloadAll()}
          >
            Refrescar
          </button>
        </div>
      </header>

      {err && (
        <p className="rounded border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
          {err}
        </p>
      )}

      <section className="rounded-lg border border-surface-border bg-surface-raised p-4">
        <h2 className="text-lg font-medium text-white">Categorías</h2>
        <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => void submitCategory(e)}>
          <input
            placeholder="Nueva categoría"
            value={newCat}
            onChange={(e) => setNewCat(e.target.value)}
            className="min-w-[200px] flex-1 rounded border border-surface-border bg-surface px-3 py-2 text-white placeholder:text-slate-600"
          />
          <button
            type="submit"
            disabled={busy || !newCat.trim()}
            className="rounded bg-accent px-4 py-2 text-sm font-medium text-slate-950 hover:bg-sky-300 disabled:opacity-40"
          >
            Crear
          </button>
        </form>
        <ul className="mt-4 divide-y divide-surface-border">
          {!categories.length && <li className="py-3 text-sm text-slate-500">Sin categorías aún.</li>}
          {categories.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 py-3">
              {editingCatId === c.id ? (
                <>
                  <input
                    value={renameBuf}
                    onChange={(e) => setRenameBuf(e.target.value)}
                    className="min-w-[12rem] flex-1 rounded border border-surface-border bg-surface px-2 py-1 text-white"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    className="rounded bg-emerald-600 px-3 py-1 text-xs text-white"
                    onClick={() => void saveRename(c.id)}
                  >
                    Guardar
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="rounded px-3 py-1 text-xs text-slate-400"
                    onClick={() => setEditingCatId(null)}
                  >
                    Cancelar
                  </button>
                </>
              ) : (
                <>
                  <span className="flex-1 font-medium text-slate-200">{c.name}</span>
                  <button
                    type="button"
                    disabled={busy}
                    className="text-xs text-sky-400 hover:underline"
                    onClick={() => {
                      setEditingCatId(c.id);
                      setRenameBuf(c.name);
                    }}
                  >
                    Renombrar
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="text-xs text-rose-400 hover:underline"
                    onClick={() => void deleteCategory(c.id)}
                  >
                    Eliminar
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-lg border border-amber-900/40 bg-amber-950/20 p-4">
        <h2 className="text-lg font-medium text-amber-100">Alertas de stock</h2>
        <p className="mt-1 text-xs text-amber-200/70">
          Activos por debajo del mínimo (<code>/inventory/low-stock</code>).
        </p>
        <div className="mt-3 overflow-auto rounded border border-surface-border">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-surface-border bg-surface-raised text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">SKU</th>
                <th className="px-3 py-2">Producto</th>
                <th className="px-3 py-2 text-right">Stock</th>
                <th className="px-3 py-2 text-right">Mínimo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {!lowStockRows.length && (
                <tr>
                  <td colSpan={4} className="px-3 py-6 text-center text-slate-500">
                    Ningún activo está bajo el mínimo configurado.
                  </td>
                </tr>
              )}
              {lowStockRows.map((r) => (
                <tr key={r.id} className="bg-surface">
                  <td className="px-3 py-2 font-mono text-xs">{r.sku}</td>
                  <td className="px-3 py-2 text-slate-100">{r.name}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-rose-200">
                    {formatDecimalCo(r.stock)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-400">
                    {formatDecimalCo(r.minStock)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-lg border border-teal-900/40 bg-teal-950/20 p-4">
        <h2 className="text-lg font-medium text-teal-50">Inversión en stock (costo)</h2>
        <p className="mt-1 text-xs text-teal-200/75">
          Suma por producto del stock × costo unitario del producto. En cada{' '}
          <strong className="font-medium text-teal-100">entrada por compra</strong> puedes cargar el
          costo total del lote: se guarda en el historial y se actualiza el costo unitario (total ÷
          cantidad) para esa referencia contable en inventario.
        </p>
        <p className="mt-4 text-2xl font-semibold tabular-nums text-white">
          {investment ? formatMoney(investment.totalInvestmentCost) : busy ? '…' : '—'}
        </p>
        <p className="text-xs text-slate-500">Total estimado por costos registrados.</p>
        <div className="mt-4 overflow-auto rounded border border-surface-border">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-surface-border bg-surface-raised text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">SKU</th>
                <th className="px-3 py-2">Producto</th>
                <th className="px-3 py-2">Est.</th>
                <th className="px-3 py-2 text-right">Stock</th>
                <th className="px-3 py-2 text-right">Costo unit.</th>
                <th className="px-3 py-2 text-right">Valor inventario</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {!investment?.products.length && (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                    {busy ? 'Cargando…' : 'Sin productos en esta sede.'}
                  </td>
                </tr>
              )}
              {investment?.products.map((r) => (
                <tr key={r.productId} className="bg-surface">
                  <td className="px-3 py-2 font-mono text-xs text-slate-300">{r.sku}</td>
                  <td className="max-w-[14rem] truncate px-3 py-2 text-slate-100">{r.name}</td>
                  <td className="px-3 py-2 text-xs">{r.active ? 'Activo' : 'Inactivo'}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatDecimalCo(r.stock)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatMoney(r.unitCostPrice)}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-medium text-teal-100">
                    {formatMoney(r.lineTotalCostValue)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-medium text-white">Productos</h2>
          <button
            type="button"
            disabled={busy}
            className="rounded bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
            onClick={() => {
              openProductSheet({ mode: 'create' });
              setForm(emptyForm());
            }}
          >
            Nuevo producto
          </button>
        </div>
        <div className="flex flex-wrap gap-3">
          <input
            placeholder="Buscar por nombre, SKU o código…"
            value={prodQuery}
            onChange={(e) => setProdQuery(e.target.value)}
            className="min-w-[220px] flex-1 rounded border border-surface-border bg-surface-raised px-3 py-2 text-white placeholder:text-slate-600"
          />
          <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-400">
            <input
              type="checkbox"
              checked={includeInactive}
              disabled={busy}
              onChange={(e) => setIncludeInactive(e.target.checked)}
            />
            Ver inactivos
          </label>
        </div>
        <div className="overflow-auto rounded-lg border border-surface-border">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-surface-border bg-surface-raised text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="w-14 px-2 py-2" />
                <th className="px-3 py-2">SKU</th>
                <th className="px-3 py-2">Nombre</th>
                <th className="px-3 py-2">Código</th>
                <th className="px-3 py-2">P. venta</th>
                <th className="px-3 py-2">Stock</th>
                <th className="px-3 py-2">Categoría</th>
                <th className="px-3 py-2">Est.</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {!products.length && (
                <tr>
                  <td colSpan={9} className="px-3 py-8 text-center text-slate-500">
                    Sin resultados para este filtro.
                  </td>
                </tr>
              )}
              {products.map((p) => (
                <tr
                  key={p.id}
                  className={p.active ? 'bg-surface' : 'bg-surface/70 opacity-80'}
                >
                  <td className="px-2 py-2">
                    <ProductThumb imageUrl={p.imageUrl} alt={p.name} size="sm" />
                  </td>
                  <td className="max-w-[7rem] truncate px-3 py-2 font-mono text-xs text-slate-300">{p.sku}</td>
                  <td className="px-3 py-2 text-slate-100">{p.name}</td>
                  <td className="px-3 py-2 font-mono text-xs text-slate-400">{p.barcode ?? '—'}</td>
                  <td className="px-3 py-2 tabular-nums">{formatMoney(p.salePrice)}</td>
                  <td className="px-3 py-2 tabular-nums">{formatDecimalCo(p.stock)}</td>
                  <td className="px-3 py-2 text-xs text-slate-500">{p.category?.name ?? '—'}</td>
                  <td className="px-3 py-2">{p.active ? 'Activo' : 'Inactivo'}</td>
                  <td className="space-x-2 whitespace-nowrap px-3 py-2 text-right">
                    <button
                      type="button"
                      disabled={busy}
                      className="text-xs text-sky-400 hover:underline"
                      onClick={() => {
                        openProductSheet({ mode: 'edit', row: p });
                        setForm(rowToForm(p));
                      }}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      disabled={busy || !!sheet}
                      className="text-xs text-amber-300 hover:underline"
                      onClick={() => openMovementModal(p.id)}
                    >
                      Movimiento
                    </button>
                    {p.active ? (
                      <button
                        type="button"
                        disabled={busy}
                        className="text-xs text-rose-400 hover:underline"
                        onClick={() => void deactivateProduct(p.id, p.name)}
                      >
                        Desactivar
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        className="text-xs text-emerald-400 hover:underline"
                        onClick={() => void reactivateProduct(p.id)}
                      >
                        Reactivar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-medium text-white">Movimientos</h2>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-slate-500">
              Filtrar
              <select
                className="ml-2 rounded border border-surface-border bg-surface px-2 py-1.5 text-sm text-white"
                disabled={busy}
                value={movementFilterProductId}
                onChange={(e) => setMovementFilterProductId(e.target.value)}
              >
                <option value="">Todos los productos</option>
                {movementFilterOptions.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <div className="overflow-auto rounded-lg border border-surface-border">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-surface-border bg-surface-raised text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Fecha</th>
                <th className="px-3 py-2">Tipo</th>
                <th className="px-3 py-2">Producto</th>
                <th className="px-3 py-2 text-right">Cant.</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">Costo entrada</th>
                <th className="px-3 py-2">Nota</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {!movements.length && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                    Sin movimientos registrados aquí.
                  </td>
                </tr>
              )}
              {movements.map((mv) => (
                <tr key={mv.id} className="bg-surface">
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-slate-400">
                    {new Date(mv.createdAt).toLocaleString('es-CO', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </td>
                  <td className="px-3 py-2 text-xs text-sky-300">{movTypeLabel(mv.type)}</td>
                  <td className="max-w-[12rem] px-3 py-2">
                    <div className="truncate text-slate-200">{mv.product?.name ?? '—'}</div>
                    <div className="font-mono text-[10px] text-slate-600">{mv.product?.sku ?? mv.productId}</div>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatDecimalCo(mv.quantity)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-teal-200">
                    {mv.movementCostTotal != null && mv.movementCostTotal !== ''
                      ? formatMoney(mv.movementCostTotal)
                      : '—'}
                  </td>
                  <td className="max-w-[10rem] truncate px-3 py-2 text-xs text-slate-500">
                    {mv.note || mv.reference || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {sheet && (
        <div
          className="fixed inset-0 z-40 flex bg-black/60 p-4"
          role="dialog"
          aria-modal
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSheet(null);
          }}
        >
          <div
            className="ml-auto flex h-full max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-surface-border bg-surface-raised shadow-xl"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <header className="border-b border-surface-border px-4 py-3">
              <h3 className="text-lg font-semibold text-white">
                {sheet.mode === 'create' ? 'Nuevo producto' : `Editar — ${sheet.row.name}`}
              </h3>
            </header>
            <form className="flex flex-1 flex-col overflow-y-auto" onSubmit={(e) => void submitProduct(e)}>
              <div className="space-y-3 p-4">
                <label className="block text-xs text-slate-400">
                  SKU *
                  <input
                    required
                    value={form.sku}
                    onChange={(e) => setForm((s) => ({ ...s, sku: e.target.value }))}
                    className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-2 text-white"
                  />
                </label>
                <label className="block text-xs text-slate-400">
                  Código de barras
                  <input
                    value={form.barcode}
                    onChange={(e) => setForm((s) => ({ ...s, barcode: e.target.value }))}
                    className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-2 text-white"
                  />
                </label>
                <label className="block text-xs text-slate-400">
                  Nombre *
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))}
                    className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-2 text-white"
                  />
                </label>
                <div className="rounded border border-surface-border bg-surface p-3">
                  <p className="mb-2 text-xs text-slate-400">Imagen del producto</p>
                  <div className="flex flex-wrap items-center gap-3">
                    <ProductThumb
                      imageUrl={removeImage ? null : imagePreview}
                      alt={form.name || 'Vista previa'}
                      size="lg"
                    />
                    <div className="flex min-w-[10rem] flex-1 flex-col gap-2">
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        className="text-xs text-slate-400 file:mr-2 file:rounded file:border-0 file:bg-sky-600 file:px-2 file:py-1 file:text-xs file:text-white"
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          setImageFile(file);
                          setRemoveImage(false);
                          if (file) {
                            setImagePreview(URL.createObjectURL(file));
                          } else if (sheet.mode === 'edit') {
                            setImagePreview(productImageSrc(sheet.row.imageUrl));
                          } else {
                            setImagePreview(null);
                          }
                        }}
                      />
                      <p className="text-[10px] text-slate-600">JPG, PNG, WebP o GIF · máx. 2 MB</p>
                      {(imagePreview || (sheet.mode === 'edit' && sheet.row.imageUrl && !removeImage)) && (
                        <button
                          type="button"
                          className="self-start text-xs text-rose-400 hover:underline"
                          onClick={() => {
                            setImageFile(null);
                            setRemoveImage(true);
                            setImagePreview(null);
                          }}
                        >
                          Quitar imagen
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs text-slate-400">
                    Precio venta *
                    <input
                      required
                      inputMode="decimal"
                      value={form.salePrice}
                      onChange={(e) => setForm((s) => ({ ...s, salePrice: e.target.value }))}
                      className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-2 text-white"
                    />
                  </label>
                  <label className="block text-xs text-slate-400">
                    Costo *
                    <input
                      required
                      inputMode="decimal"
                      value={form.costPrice}
                      onChange={(e) => setForm((s) => ({ ...s, costPrice: e.target.value }))}
                      className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-2 text-white"
                    />
                  </label>
                  <label className="block text-xs text-slate-400">
                    Stock *
                    <input
                      required
                      inputMode="decimal"
                      value={form.stock}
                      onChange={(e) => setForm((s) => ({ ...s, stock: e.target.value }))}
                      className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-2 text-white"
                    />
                  </label>
                  <label className="block text-xs text-slate-400">
                    Stock mín *
                    <input
                      required
                      inputMode="decimal"
                      value={form.minStock}
                      onChange={(e) => setForm((s) => ({ ...s, minStock: e.target.value }))}
                      className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-2 text-white"
                    />
                  </label>
                </div>
                <label className="block text-xs text-slate-400">
                  Unidad
                  <select
                    value={form.unit}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (isUnit(v)) setForm((s) => ({ ...s, unit: v }));
                    }}
                    className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-2 text-white"
                  >
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs text-slate-400">
                  Categoría
                  <select
                    value={form.categoryId}
                    onChange={(e) => setForm((s) => ({ ...s, categoryId: e.target.value }))}
                    className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-2 text-white"
                  >
                    <option value="">— ninguna —</option>
                    {categoryOpts.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs text-slate-400">
                  Marca
                  <input
                    value={form.brand}
                    onChange={(e) => setForm((s) => ({ ...s, brand: e.target.value }))}
                    className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-2 text-white"
                  />
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.active}
                    onChange={(e) => setForm((s) => ({ ...s, active: e.target.checked }))}
                  />
                  Activo. Los inactivos no salen en el POS con el flujo habitual de venta.
                </label>
              </div>
              <footer className="flex justify-end gap-2 border-t border-surface-border p-4">
                <button
                  type="button"
                  className="rounded px-4 py-2 text-sm text-slate-400"
                  onClick={() => setSheet(null)}
                >
                  Cerrar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded bg-accent px-4 py-2 text-sm font-medium text-slate-950 hover:bg-sky-300 disabled:opacity-50"
                >
                  Guardar
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}

      {movementModal && (
        <div
          className="fixed inset-0 z-[50] flex bg-black/60 p-4"
          role="dialog"
          aria-modal
          onMouseDown={(e) => {
            if (!busy && e.target === e.currentTarget) setMovementModal(false);
          }}
        >
          <div
            className="m-auto flex w-full max-w-md flex-col overflow-hidden rounded-lg border border-surface-border bg-surface-raised shadow-xl"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <header className="border-b border-surface-border px-4 py-3">
              <h3 className="text-lg font-semibold text-white">Registrar movimiento de stock</h3>
              <p className="mt-1 text-xs text-slate-500">
                Entrada/salidas manuales. Las ventas del POS registran otro tipo de salida automáticamente.
              </p>
            </header>
            <form className="flex flex-col gap-3 p-4" onSubmit={(e) => void submitMovement(e)}>
              <label className="block text-xs text-slate-400">
                Producto *
                <select
                  required
                  className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-2 text-white"
                  value={movForm.productId}
                  disabled={busy}
                  onChange={(e) => setMovForm((s) => ({ ...s, productId: e.target.value }))}
                >
                  <option value="">— selecciona —</option>
                  {(pickProducts.length ? pickProducts : products).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.sku})
                      {!p.active ? ' [inactivo]' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs text-slate-400">
                Tipo *
                <select
                  required
                  className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-2 text-white"
                  value={movForm.type}
                  disabled={busy}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!isMovAdmin(v)) return;
                    setMovForm((s) => ({
                      ...s,
                      type: v,
                      purchaseCostTotal: v === 'IN_PURCHASE' ? s.purchaseCostTotal : '',
                    }));
                  }}
                >
                  {MOV_ADMIN.map((t) => (
                    <option key={t} value={t}>
                      {movTypeLabel(t)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs text-slate-400">
                Cantidad (siempre valor positivo; según tipo suma o resta stock) *
                <input
                  required
                  inputMode="decimal"
                  className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-2 text-white"
                  value={movForm.quantity}
                  disabled={busy}
                  onChange={(e) => setMovForm((s) => ({ ...s, quantity: e.target.value }))}
                />
              </label>
              {movForm.type === 'IN_PURCHASE' && (
                <label className="block text-xs text-slate-400">
                  Costo total de la compra (del lote que entra) *
                  <input
                    required
                    inputMode="decimal"
                    className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-2 text-white"
                    value={movForm.purchaseCostTotal}
                    placeholder="Ej. según factura proveedor"
                    disabled={busy}
                    onChange={(e) =>
                      setMovForm((s) => ({ ...s, purchaseCostTotal: e.target.value }))
                    }
                  />
                </label>
              )}
              <label className="block text-xs text-slate-400">
                Nota
                <input
                  className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-2 text-white"
                  value={movForm.note}
                  disabled={busy}
                  onChange={(e) => setMovForm((s) => ({ ...s, note: e.target.value }))}
                />
              </label>
              <label className="block text-xs text-slate-400">
                Referencia (ej. número de orden)
                <input
                  className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-2 text-white"
                  value={movForm.reference}
                  disabled={busy}
                  onChange={(e) => setMovForm((s) => ({ ...s, reference: e.target.value }))}
                />
              </label>
              <footer className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  className="rounded px-4 py-2 text-sm text-slate-400"
                  onClick={() => setMovementModal(false)}
                >
                  Cerrar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-500 disabled:opacity-50"
                >
                  Guardar movimiento
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
