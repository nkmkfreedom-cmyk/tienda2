import { Injectable, BadRequestException } from '@nestjs/common';
import type { Promotion, PromotionKind, Product } from '.prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import { DateTime } from 'luxon';
import { appTimeZone } from '../common/time/app-time';

export type CartLineIn = { productId: string; quantity: number };

export type PricedCatalogLine = {
  productId: string;
  quantity: Decimal;
  name: string;
  sku: string;
  categoryId: string | null;
  catalogLine: Decimal;
  saleUnit: Decimal;
};

export type AppliedPromotionPiece = {
  promotionId: string;
  promotionName: string;
  discount: Decimal;
};

type RuleBxgy = { anchorProductId: string; buyQty: number; freeQty: number };
type RuleCombo = { fixedPrice: number; bundle: { productId: string; qty: number }[] };
type RulePercent = {
  percent: number;
  productIds?: string[];
  categoryIds?: string[];
};
type RulePayLess = { buyQty: number; payQty: number; productIds?: string[] };
type RuleSchedule = {
  percent?: number;
  productIds?: string[];
  categoryIds?: string[];
  weekdays?: number[];
  hourStart?: number | null;
  hourEnd?: number | null;
};

const HUNDRED = new Decimal(100);

/** Metadatos opcionales en `ruleJson` (conviven con campos de la regla). */
export function promotionRuleGuards(ruleJson: unknown): {
  maxCombinationsPerSale: number | undefined;
  suppressIfPromotionIds: string[];
} {
  if (!ruleJson || typeof ruleJson !== 'object') {
    return { maxCombinationsPerSale: undefined, suppressIfPromotionIds: [] };
  }
  const o = ruleJson as Record<string, unknown>;
  let maxCombinationsPerSale: number | undefined;
  if (
    typeof o.maxCombinationsPerSale === 'number' &&
    Number.isFinite(o.maxCombinationsPerSale) &&
    o.maxCombinationsPerSale >= 1
  ) {
    maxCombinationsPerSale = Math.min(9999, Math.floor(o.maxCombinationsPerSale));
  }
  const suppressIfPromotionIds = Array.isArray(o.suppressIfPromotionIds)
    ? o.suppressIfPromotionIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    : [];
  return { maxCombinationsPerSale, suppressIfPromotionIds };
}

function suppressGuardBlocks(promotion: Promotion, appliedIds: Set<string>): boolean {
  const { suppressIfPromotionIds } = promotionRuleGuards(promotion.ruleJson);
  return suppressIfPromotionIds.some((id) => appliedIds.has(id));
}

function cloneRemainMoney(source: Map<string, Decimal>): Map<string, Decimal> {
  return new Map([...source].map(([k, v]) => [k, v]));
}

function lineMatchesPercentRule(line: PricedCatalogLine, rule: RulePercent): boolean {
  const anyFilter = !!(rule.categoryIds?.length || rule.productIds?.length);
  if (!anyFilter) return true;
  return (
    !!rule.productIds?.includes(line.productId) ||
    !!(line.categoryId && rule.categoryIds?.includes(line.categoryId))
  );
}

/** Promoción de porcentaje que participa del batch simultáneo (suma % con techo 100% por línea). */
function collectPercentPromotionLayers(
  line: PricedCatalogLine,
  pctPromotions: Promotion[],
  at: Date,
): Array<{ promo: Promotion; pct: Decimal }> {
  const layers: Array<{ promo: Promotion; pct: Decimal }> = [];

  for (const promo of pctPromotions) {
    if ((promo.kind as PromotionKind) === 'PERCENT_SELECTED') {
      const r = promo.ruleJson as RulePercent;
      const pctDec = Decimal.max(Decimal.min(new Decimal(r.percent), HUNDRED), new Decimal(0));
      if (!pctDec.gt(0)) continue;
      if (!lineMatchesPercentRule(line, r)) continue;
      layers.push({ promo, pct: pctDec });
      continue;
    }

    if ((promo.kind as PromotionKind) === 'SCHEDULE_WINDOWS') {
      const sch = promo.ruleJson as RuleSchedule;
      if (!scheduleMatches(sch, at)) continue;
      if (sch.percent === undefined || sch.percent === null) continue;
      const r: RulePercent = {
        percent: sch.percent,
        categoryIds: sch.categoryIds,
        productIds: sch.productIds,
      };
      const pctDec = Decimal.max(Decimal.min(new Decimal(sch.percent), HUNDRED), new Decimal(0));
      if (!pctDec.gt(0)) continue;
      if (!lineMatchesPercentRule(line, r)) continue;
      layers.push({ promo, pct: pctDec });
    }
  }

  return layers;
}

@Injectable()
export class PromotionEngineService {
  isPromotionActiveNow(p: Promotion, at: Date): boolean {
    if (!p.active) return false;
    const t = at.getTime();
    const startsOk = new Date(p.startsAt).getTime() <= t;
    const endsOk = new Date(p.endsAt).getTime() >= t;
    return startsOk && endsOk;
  }

  evaluateSync(params: {
    products: Product[];
    promotions: Promotion[];
    cart: CartLineIn[];
    at?: Date;
    /** IDs de promociones que la caja elige no aplicar (aunque el motor las habilitaría). */
    excludedPromotionIds?: string[];
  }): {
    subtotalCatalog: Decimal;
    discountPromotions: Decimal;
    applications: AppliedPromotionPiece[];
    catalogLines: PricedCatalogLine[];
  } {
    const now = params.at ?? new Date();
    const excluded = new Set((params.excludedPromotionIds ?? []).filter((x) => typeof x === 'string' && x.length > 0));
    const appliedPromotionIds = new Set<string>();

    const qtyByPid = new Map<string, Decimal>();
    for (const row of params.cart) {
      if (!(row.quantity > 0)) {
        throw new BadRequestException('Las cantidades deben ser positivas');
      }

      qtyByPid.set(
        row.productId,
        (qtyByPid.get(row.productId) ?? new Decimal(0)).plus(new Decimal(row.quantity)),
      );
    }

    const productById = new Map(params.products.map((p) => [p.id, p]));
    const catalogLines: PricedCatalogLine[] = [];
    let subtotalCatalog = new Decimal(0);

    for (const [pid, qty] of qtyByPid.entries()) {
      const p = productById.get(pid);
      if (!p) {
        throw new BadRequestException(`Producto no encontrado (${pid})`);
      }
      const saleUnit = new Decimal(p.salePrice.toString());

      const catalogLine = qty.mul(saleUnit);
      catalogLines.push({
        productId: pid,
        quantity: qty,
        name: p.name,
        sku: p.sku,
        categoryId: p.categoryId,
        catalogLine,
        saleUnit,
      });
      subtotalCatalog = subtotalCatalog.plus(catalogLine);
    }

    const remainMoney = new Map<string, Decimal>();
    catalogLines.forEach((l) => remainMoney.set(l.productId, l.catalogLine));

    const activeSorted = [...params.promotions]
      .filter((p) => this.isPromotionActiveNow(p, now))
      .filter((p) => !excluded.has(p.id))
      .sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));

    const pctPromotions = PromotionEngineService.pickPercentPromotions(activeSorted, now);

    const pctIdSet = new Set(pctPromotions.map((p) => p.id));
    const structPromos = activeSorted.filter((p) => !pctIdSet.has(p.id));

    const applications: AppliedPromotionPiece[] = [];

    const effQtyFloorOf = (): Map<string, number> => {
      const out = new Map<string, number>();
      catalogLines.forEach((l) => {
        if (!l.saleUnit.gt(0)) {
          out.set(l.productId, 0);
          return;
        }

        const rm = Decimal.max(remainMoney.get(l.productId) ?? new Decimal(0), new Decimal(0));

        let qApprox = rm.div(l.saleUnit);
        qApprox = qApprox.toDecimalPlaces(6, Decimal.ROUND_HALF_UP);

        let n = Math.floor(qApprox.toNumber());
        const cap = Math.floor(l.quantity.toNumber());
        if (n > cap) n = cap;
        out.set(l.productId, Math.max(0, n));
      });
      return out;
    };

    let promoRunning = new Decimal(0);

    // ── Fase 1: promos que alteran bundles / cantidades (secuencial por prioridad).
    for (const promo of structPromos) {
      if (suppressGuardBlocks(promo, appliedPromotionIds)) continue;

      const effQtyFloor = effQtyFloorOf();
      const { maxCombinationsPerSale } = promotionRuleGuards(promo.ruleJson);
      let d = new Decimal(0);
      switch (promo.kind as PromotionKind) {
        case 'BXGY_FREE':
          d = this.discountBxgy(promo.ruleJson as RuleBxgy, qtyByPid, remainMoney, maxCombinationsPerSale);
          break;
        case 'COMBO_FIXED':
          d = this.discountCombo(
            promo.ruleJson as RuleCombo,
            remainMoney,
            catalogLines,
            effQtyFloor,
            maxCombinationsPerSale,
          );
          break;
        case 'PAY_FOR_LESS':
          d = this.discountPayLess(promo.ruleJson as RulePayLess, qtyByPid, remainMoney, maxCombinationsPerSale);
          break;
        default:
          break;
      }

      const owing = [...remainMoney.values()].reduce(
        (a, x) => a.plus(Decimal.max(x, new Decimal(0))),
        new Decimal(0),
      );
      d = Decimal.max(Decimal.min(d, owing), new Decimal(0));

      if (d.gt(0)) {
        applications.push({ promotionId: promo.id, promotionName: promo.name, discount: d });
        promoRunning = promoRunning.plus(d);
        appliedPromotionIds.add(promo.id);

        const targets =
          promo.kind === 'BXGY_FREE'
            ? [(promo.ruleJson as RuleBxgy).anchorProductId]
            : promo.kind === 'COMBO_FIXED'
              ? (promo.ruleJson as RuleCombo).bundle.map((b) => b.productId)
              : this.targetsForScatter(promo, catalogLines);

        distributeDiscountFromRemain(targets, d, remainMoney);
      }
    }

    // ── Fase 2: todas las promo de % válidas pueden actuar sobre la misma línea a la vez
    //    (los % aplicables se suman; si la suma pasa del 100% se escala proporcionalmente).
    const pctEligible = pctPromotions.filter((p) => !suppressGuardBlocks(p, appliedPromotionIds));
    if (pctEligible.length) {
      const pctAppsBefore = applications.length;
      promoRunning = promoRunning.plus(
        applyAdditivePercentageBatch(pctEligible, catalogLines, remainMoney, applications, now),
      );
      for (let k = pctAppsBefore; k < applications.length; k++) {
        appliedPromotionIds.add(applications[k]!.promotionId);
      }
    }

    promoRunning = Decimal.min(subtotalCatalog, promoRunning);

    return {
      subtotalCatalog,
      discountPromotions: promoRunning,
      applications,
      catalogLines,
    };
  }

  /** Lista activa dentro de orden global; SCHEDULE sólo incluida cuando calza ventana para `now`. */
  private static pickPercentPromotions(sortedActive: Promotion[], now: Date): Promotion[] {
    return sortedActive.filter((p) => {
      if ((p.kind as PromotionKind) === 'PERCENT_SELECTED') return true;
      if ((p.kind as PromotionKind) === 'SCHEDULE_WINDOWS') {
        const sch = p.ruleJson as RuleSchedule;
        if (sch.percent === undefined || sch.percent === null) return false;
        return scheduleMatches(sch, now);
      }
      return false;
    });
  }

  private targetsForScatter(promo: Promotion, catalogLines: PricedCatalogLine[]): string[] {
    const kind = String(promo.kind);

    if (kind === 'PERCENT_SELECTED') {
      const r = promo.ruleJson as RulePercent;
      if (!r.productIds?.length && !r.categoryIds?.length) {
        return catalogLines.map((l) => l.productId);
      }
      const out = new Set<string>();
      catalogLines.forEach((l) => {
        const byProd = !!r.productIds?.includes(l.productId);
        const byCat = !!(r.categoryIds?.length && l.categoryId && r.categoryIds.includes(l.categoryId));
        if (byProd || byCat) out.add(l.productId);
      });
      return [...out];
    }

    if (kind === 'SCHEDULE_WINDOWS') {
      const r = promo.ruleJson as RuleSchedule;
      const r2: RulePercent = {
        percent: r.percent ?? 0,
        categoryIds: r.categoryIds,
        productIds: r.productIds,
      };
      if (!r2.productIds?.length && !r2.categoryIds?.length) {
        return catalogLines.map((l) => l.productId);
      }
      const out = new Set<string>();
      catalogLines.forEach((l) => {
        const byProd = !!r2.productIds?.includes(l.productId);
        const byCat = !!(r2.categoryIds?.length && l.categoryId && r2.categoryIds.includes(l.categoryId));
        if (byProd || byCat) out.add(l.productId);
      });
      return [...out];
    }

    if (kind === 'PAY_FOR_LESS') {
      const r = promo.ruleJson as RulePayLess;
      const set = new Set<string>(r.productIds?.length ? r.productIds : catalogLines.map((l) => l.productId));
      return [...set];
    }

    return catalogLines.map((l) => l.productId);
  }

  private discountBxgy(
    rule: RuleBxgy,
    qtyByPid: Map<string, Decimal>,
    remainMoney: Map<string, Decimal>,
    maxCombinations?: number,
  ): Decimal {
    const pid = rule.anchorProductId;

    const q = qtyByPid.get(pid);
    const rm = Decimal.max(remainMoney.get(pid) ?? new Decimal(0), new Decimal(0));

    if (!q?.gt(0) || !rm.gt(0)) return new Decimal(0);

    const buy = Math.max(1, Math.floor(rule.buyQty));
    const free = Math.max(1, Math.floor(rule.freeQty));
    const cycle = buy + free;
    const qn = Math.max(0, q.toNumber());
    let cycles = Math.floor(qn / cycle);
    if (maxCombinations !== undefined && maxCombinations >= 1) {
      cycles = Math.min(cycles, maxCombinations);
    }
    const rem = qn - cycles * cycle;
    const payableUnits = cycles * buy + Math.min(rem, buy);
    const freeUnits = qn - payableUnits;

    if (freeUnits <= 0 || payableUnits <= 0) return new Decimal(0);

    const unitEquivalent = rm.div(q);
    return Decimal.min(unitEquivalent.mul(freeUnits), rm);
  }

  private discountCombo(
    rule: RuleCombo,
    remainMoney: Map<string, Decimal>,
    catalogLines: PricedCatalogLine[],
    effQtyFloor: Map<string, number>,
    maxCombinations?: number,
  ): Decimal {
    if (!rule.bundle?.length) return new Decimal(0);

    const bundleNeed = rule.bundle.map((x) => ({
      pid: x.productId,
      qty: Math.max(1, Math.floor(x.qty)),
    }));

    let maxK = Infinity;
    for (const b of bundleNeed) {
      maxK = Math.min(maxK, Math.floor((effQtyFloor.get(b.pid) ?? 0) / b.qty));
      if (!(maxK > 0)) return new Decimal(0);
    }

    if (!Number.isFinite(maxK) || maxK <= 0) {
      return new Decimal(0);
    }

    if (maxCombinations !== undefined && maxCombinations >= 1) {
      maxK = Math.min(maxK, maxCombinations);
    }
    if (maxK <= 0) {
      return new Decimal(0);
    }

    let catalogParts = new Decimal(0);
    for (const b of bundleNeed) {
      const line = catalogLines.find((l) => l.productId === b.pid);
      if (!line) return new Decimal(0);
      catalogParts = catalogParts.plus(line.saleUnit.mul(b.qty));
    }

    const catalogMoney = catalogParts.mul(new Decimal(maxK));
    const fixedMoney = new Decimal(rule.fixedPrice).mul(new Decimal(maxK));
    const rawDiscount = Decimal.max(catalogMoney.minus(fixedMoney), new Decimal(0));

    const capRemain = bundleNeed.reduce((s, b) => {
      const rmul = Decimal.max(remainMoney.get(b.pid) ?? new Decimal(0), new Decimal(0));
      return s.plus(rmul);
    }, new Decimal(0));

    return Decimal.min(rawDiscount, capRemain);
  }

  private discountPayLess(
    rule: RulePayLess,
    qtyByPid: Map<string, Decimal>,
    remainMoney: Map<string, Decimal>,
    maxCombinations?: number,
  ): Decimal {
    const buyQty = Math.max(1, Math.floor(rule.buyQty));
    const payQty = Math.max(0, Math.floor(rule.payQty));
    const pids = rule.productIds?.length ? [...rule.productIds] : [...qtyByPid.keys()];
    let totalDiscount = new Decimal(0);

    for (const pid of pids) {
      const qty = qtyByPid.get(pid);
      if (!qty?.gt(0)) continue;

      const q = qty.toNumber();
      const rm = Decimal.max(remainMoney.get(pid) ?? new Decimal(0), new Decimal(0));
      if (!rm.gt(0)) continue;

      const unitEq = rm.div(qty);
      let cycles = Math.floor(q / buyQty);
      if (maxCombinations !== undefined && maxCombinations >= 1) {
        cycles = Math.min(cycles, maxCombinations);
      }
      const rem = q - cycles * buyQty;
      const payableUnits = cycles * payQty + rem;
      const freeUnits = Math.max(0, q - payableUnits);
      const lineDisc = Decimal.min(unitEq.mul(freeUnits), rm);
      totalDiscount = totalDiscount.plus(lineDisc);
    }

    return totalDiscount;
  }
}

function scheduleMatches(rule: RuleSchedule, at: Date): boolean {
  const z = DateTime.fromJSDate(at, { zone: 'utc' }).setZone(appTimeZone());
  const wdLuxon = z.weekday;
  const wdJs = wdLuxon === 7 ? 0 : wdLuxon;
  if (rule.weekdays?.length && !rule.weekdays.includes(wdJs)) {
    return false;
  }

  const h = z.hour + z.minute / 60 + z.second / 3600;
  if (typeof rule.hourStart === 'number' && typeof rule.hourEnd === 'number') {
    if (h < rule.hourStart || h >= rule.hourEnd) return false;
  }

  return true;
}

function distributeDiscountFromRemain(targets: string[], discountMoney: Decimal, remainMoney: Map<string, Decimal>): void {
  let eligible = new Decimal(0);
  const uniq = [...new Set(targets)];

  uniq.forEach((pid) => {
    eligible = eligible.plus(Decimal.max(remainMoney.get(pid) ?? new Decimal(0), new Decimal(0)));
  });

  const take = Decimal.min(discountMoney, eligible);

  uniq.forEach((pid) => {
    const before = Decimal.max(remainMoney.get(pid) ?? new Decimal(0), new Decimal(0));
    const part = eligible.greaterThan(0) ? take.mul(before).div(eligible) : new Decimal(0);
    remainMoney.set(pid, Decimal.max(new Decimal(0), before.minus(part)));
  });
}

/**
 * Calcula todos los descuentos % contra el saldo después de combos/BXGY/pay‑for‑less
 * y rebaja remainMoney línea por línea. Actualiza applications con una fila por promo con descuento > 0.
 */
function applyAdditivePercentageBatch(
  pctPromotions: Promotion[],
  catalogLines: PricedCatalogLine[],
  remainMoney: Map<string, Decimal>,
  applications: AppliedPromotionPiece[],
  at: Date,
): Decimal {
  const pctBaseSnap = cloneRemainMoney(remainMoney);
  const contribByPromotion = new Map<string, Decimal>();

  let totalTake = new Decimal(0);

  for (const line of catalogLines) {
    const snap = Decimal.max(pctBaseSnap.get(line.productId) ?? new Decimal(0), new Decimal(0));
    if (!snap.gt(0)) continue;

    const layers = collectPercentPromotionLayers(line, pctPromotions, at);
    if (!layers.length) continue;

    const sumP = layers.reduce((acc, ly) => acc.plus(ly.pct), new Decimal(0));
    if (!sumP.gt(0)) continue;

    const factor = Decimal.min(sumP, HUNDRED).div(sumP);

    const pieces: Array<{ promoId: string; piece: Decimal }> = [];
    let lineCombined = new Decimal(0);
    for (const ly of layers) {
      const piece = snap.mul(ly.pct).div(HUNDRED).mul(factor);
      pieces.push({ promoId: ly.promo.id, piece });
      lineCombined = lineCombined.plus(piece);
    }

    const rmLive = Decimal.max(remainMoney.get(line.productId) ?? new Decimal(0), new Decimal(0));
    const take = Decimal.min(lineCombined, rmLive);

    const scale = lineCombined.gt(0) ? take.div(lineCombined) : new Decimal(0);
    for (const { promoId, piece } of pieces) {
      const adj = piece.mul(scale);
      if (!adj.gt(0)) continue;
      const prev = contribByPromotion.get(promoId) ?? new Decimal(0);
      contribByPromotion.set(promoId, prev.plus(adj));
    }

    remainMoney.set(line.productId, rmLive.minus(take));
    totalTake = totalTake.plus(take);
  }

  for (const promo of pctPromotions) {
    const dRaw = contribByPromotion.get(promo.id) ?? new Decimal(0);
    const d = dRaw.toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
    if (d.gt(0)) {
      applications.push({
        promotionId: promo.id,
        promotionName: promo.name,
        discount: d,
      });
    }
  }

  return totalTake;
}
