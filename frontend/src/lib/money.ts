/** Locale monetario Colombia (punto miles, coma decimal si aplica). */
const LOCALE_CO = 'es-CO';
const COP = 'COP';

/** ISO 4217 usado por la aplicación para importes monetarios */
export const APP_CURRENCY = COP;

/** Número seguro desde Decimal/string de la API Nest/Prisma (JSON usa punto decimal). */
export function decimalishToNumber(v: unknown): number {
  if (typeof v === 'number' && !Number.isNaN(v)) return v;
  return Number.parseFloat(String(v ?? '0')) || 0;
}

/** Pesos COP con como máximo 2 decimales (visualización / caja). */
export function roundMoney2(amount: unknown): number {
  const n = decimalishToNumber(amount);
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(2));
}

/**
 * Formatea montos como pesos colombianos (COP): miles con punto, coma decimal.
 * Como máximo 2 decimales.
 */
export function formatMoney(amount: unknown): string {
  const n = roundMoney2(amount);
  return new Intl.NumberFormat(LOCALE_CO, {
    style: 'currency',
    currency: COP,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(n);
}

/**
 * Cantidades / decimales en notación colombiana sin símbolo de moneda (stock, peso, litros…).
 */
export function formatDecimalCo(
  amount: unknown,
  opts?: { minimumFractionDigits?: number; maximumFractionDigits?: number },
): string {
  const n = decimalishToNumber(amount);
  return new Intl.NumberFormat(LOCALE_CO, {
    minimumFractionDigits: opts?.minimumFractionDigits ?? 0,
    maximumFractionDigits: opts?.maximumFractionDigits ?? 4,
  }).format(n);
}

/**
 * Agrupación tipo Colombia sin coma decimal: `\d{1,3}(\.\d{3})+` ej. `1.234.567`.
 * Si no coincide, `Number.parseFloat` respeta punto como decimal por compatibilidad con teclado numérico.
 */
const GROUPED_DOT_THOUSANDS_CO = /^(\d{1,3})(\.\d{3})+$/;

/**
 * Interpreta entrada humana colombiana:
 * - `12.345,67` miles con punto, decimales con coma
 * - `12345` o `12345,67`
 * - Con agrupamiento `12.345` → 12345
 */
export function parseColDecimal(raw: string): number {
  const s = String(raw ?? '')
    .trim()
    .replace(/\$/g, '')
    .replace(/\u00a0/g, '')
    .replace(/\s/g, '')
    .replace(/cop/gi, '');
  if (!s) return Number.NaN;
  if (s.includes(',')) {
    const n = Number.parseFloat(s.replace(/\./g, '').replace(',', '.'));
    return n;
  }
  if (!s.includes('.')) {
    return Number.parseFloat(s);
  }
  if (GROUPED_DOT_THOUSANDS_CO.test(s)) {
    return Number.parseFloat(s.replace(/\./g, ''));
  }
  return Number.parseFloat(s);
}

/**
 * Campo de texto de importe (ej. POS): entrada colombiana; vacío ⇒ 0.
 * Cadena ilegible ⇒ 0 (mismo comportamiento laxo histórico con `decimalishToNumber`).
 */
export function moneyInputNumber(raw: unknown): number {
  const s = String(raw ?? '').trim();
  if (!s) return 0;
  const n = parseColDecimal(s);
  return Number.isFinite(n) ? n : 0;
}
