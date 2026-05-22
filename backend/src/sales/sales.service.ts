import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '.prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import { resolveActiveBranch } from '../common/branch/resolve-branch';
import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';
import {
  formatInstantInAppZone,
  localCalendarDayBoundsUtc,
  localMonthBoundsUtcFromYm,
} from '../common/time/app-time';
import { PrismaService } from '../prisma/prisma.service';
import { PromotionEngineService } from '../promotions/promotion-engine.service';
import type { CreateSaleDto } from './dto/create-sale.dto';

const rnd = (d: Decimal) => d.toDecimalPlaces(4, Decimal.ROUND_HALF_UP);

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: PromotionEngineService,
  ) {}

  private async branch(branchHeader: string | null, user: JwtPayloadUser) {
    return resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
  }

  async checkout(branchHeader: string | null, user: JwtPayloadUser, dto: CreateSaleDto) {
    const { branchId } = await this.branch(branchHeader, user);
    const cart = dto.lines.map((l) => ({ productId: l.productId, quantity: l.quantity }));

    return this.prisma.$transaction(async (tx) => {
      const ids = [...new Set(cart.map((c) => c.productId))];
      const products = await tx.product.findMany({
        where: { branchId, id: { in: ids }, active: true },
      });
      if (products.length !== ids.length) {
        throw new BadRequestException('Productos incompletos o inactivos');
      }

      const promotionRows = await tx.promotion.findMany({ where: { branchId } });
      const ev = this.engine.evaluateSync({
        products,
        promotions: promotionRows,
        cart,
        excludedPromotionIds: dto.excludedPromotionIds,
      });

      const subCat = ev.subtotalCatalog;
      const promoAmt = ev.discountPromotions;
      const capMan = Decimal.max(subCat.minus(promoAmt), new Decimal(0));
      let manual = dto.manualDiscount != null ? new Decimal(dto.manualDiscount) : new Decimal(0);
      manual = Decimal.min(Decimal.max(manual, new Decimal(0)), capMan);

      const subAfter = rnd(subCat.minus(promoAmt).minus(manual));
      const paySum = dto.payments.reduce((a, p) => a.plus(new Decimal(p.amount)), new Decimal(0));
      if (rnd(paySum).minus(subAfter).abs().greaterThan(new Decimal('0.05'))) {
        throw new BadRequestException('Los pagos no coinciden con el total');
      }

      const qtyBy = new Map<string, Decimal>();
      for (const row of dto.lines) {
        const q = new Decimal(row.quantity);
        qtyBy.set(row.productId, (qtyBy.get(row.productId) ?? new Decimal(0)).plus(q));
      }

      const byPid = new Map(products.map((p) => [p.id, p]));
      for (const [pid, q] of qtyBy.entries()) {
        const prod = byPid.get(pid)!;
        if (new Decimal(prod.stock.toString()).lessThan(q)) {
          throw new BadRequestException(`Sin stock: ${prod.name}`);
        }
      }

      const den = subCat.greaterThan(0) ? subCat : new Decimal(1);

      let costSold = new Decimal(0);
      let profitTot = new Decimal(0);

      const itemsPayload = ev.catalogLines.map((ln) => {
        const pRow = byPid.get(ln.productId)!;
        const cl = ln.catalogLine;
        const promoShare = promoAmt.gt(0) ? rnd(promoAmt.mul(cl).div(den)) : new Decimal(0);
        const manShare = manual.gt(0) ? rnd(manual.mul(cl).div(den)) : new Decimal(0);
        const disc = promoShare.plus(manShare);
        const lineTot = rnd(cl.minus(disc));
        const cu = new Decimal(pRow.costPrice.toString());
        const lc = rnd(cu.mul(ln.quantity));
        costSold = costSold.plus(lc);
        profitTot = profitTot.plus(lineTot.minus(lc));
        return {
          productId: ln.productId,
          quantity: ln.quantity,
          unitCatalog: ln.saleUnit,
          lineSubtotal: cl,
          discountShare: disc,
          lineTotal: lineTot,
          costUnitAtSale: cu,
          lineCost: lc,
          promotionsMeta: {
            promoShare: promoShare.toFixed(4),
            manualShare: manShare.toFixed(4),
          },
        };
      });

      const payPayload = dto.payments.map((p) => ({
        kind: p.kind,
        amount: rnd(new Decimal(p.amount)),
      }));

      const sale = await tx.sale.create({
        data: {
          branchId,
          cashierId: user.sub,
          status: 'COMPLETED',
          subtotalCatalog: rnd(subCat),
          discountPromotions: rnd(promoAmt),
          manualDiscount: rnd(manual),
          subtotalAfterDisc: subAfter,
          taxTotal: new Decimal(0),
          total: subAfter,
          profit: rnd(profitTot),
          costSold: rnd(costSold),
          paymentsJson: dto.payments as unknown as Prisma.InputJsonValue,
          note: dto.note ?? undefined,
        },
      });

      await tx.saleItem.createMany({
        data: itemsPayload.map((row) => ({ ...row, saleId: sale.id })),
      });

      await tx.mixedPayment.createMany({
        data: payPayload.map((row) => ({ ...row, saleId: sale.id })),
      });

      for (const a of ev.applications) {
        await tx.promotionApplication.create({
          data: {
            saleId: sale.id,
            promotionId: a.promotionId,
            label: a.promotionName,
            discountTotal: rnd(a.discount),
          },
        });
      }

      for (const [pid, q] of qtyBy.entries()) {
        await tx.inventoryMovement.create({
          data: {
            branchId,
            productId: pid,
            type: 'OUT_SALE',
            quantity: q,
            reference: sale.id,
            note: 'Ventas POS',
            createdById: user.sub,
          },
        });

        await tx.product.update({
          where: { id: pid },
          data: { stock: { decrement: q } },
        });
      }

      await tx.auditLog.create({
        data: {
          branchId,
          userId: user.sub,
          action: 'SALE_CREATED',
          entityType: 'Sale',
          entityId: sale.id,
          payload: { total: subAfter.toFixed(4), lineCount: dto.lines.length },
        },
      });

      const checkout = await tx.sale.findUnique({
        where: { id: sale.id },
        include: {
          items: { include: { product: true } },
          applications: { include: { promotion: true } },
          mixedPayments: true,
          cashier: { select: { email: true, fullName: true } },
        },
      });
      if (!checkout) {
        throw new BadRequestException('Venta no disponible tras guardado');
      }
      return checkout;
    });
  }

  async list(branchHeader: string | null, user: JwtPayloadUser, take = 80) {
    const { branchId } = await this.branch(branchHeader, user);
    return this.prisma.sale.findMany({
      where: { branchId, status: 'COMPLETED' },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(take, 1), 200),
      include: {
        cashier: { select: { email: true, fullName: true } },
        items: { include: { product: { select: { name: true, sku: true } } } },
      },
    });
  }

  /** Detalle imprimible (ticket) — ADMIN, mismo acotado por sucursal activa. */
  async detail(id: string, branchHeader: string | null, user: JwtPayloadUser) {
    const { branchId } = await this.branch(branchHeader, user);
    const sale = await this.prisma.sale.findFirst({
      where: { id, branchId, status: 'COMPLETED' },
      include: {
        items: { include: { product: true } },
        applications: { include: { promotion: true } },
        mixedPayments: true,
        cashier: { select: { email: true, fullName: true } },
      },
    });
    if (!sale) throw new NotFoundException();
    return sale;
  }

  async reportDaily(branchHeader: string | null, user: JwtPayloadUser, isoDay?: string) {
    const { branchId } = await this.branch(branchHeader, user);
    let bounds: { start: Date; end: Date; calendarDate: string };
    try {
      bounds = localCalendarDayBoundsUtc(isoDay);
    } catch {
      throw new BadRequestException('Fecha inválida (usa YYYY-MM-DD del calendario de la tienda)');
    }

    const { start, end, calendarDate } = bounds;

    const where = {
      branchId,
      status: 'COMPLETED' as const,
      createdAt: { gte: start, lt: end },
    };

    const agg = await this.prisma.sale.aggregate({
      where,
      _sum: { total: true, profit: true, discountPromotions: true, manualDiscount: true },
      _count: true,
    });

    const topProducts = await this.prisma.saleItem.groupBy({
      by: ['productId'],
      where: { sale: where },
      _sum: { quantity: true, lineTotal: true },
      orderBy: { _sum: { quantity: 'desc' } },
      take: 8,
    });

    const productNames = await this.prisma.product.findMany({
      where: {
        branchId,
        id: { in: topProducts.map((r) => r.productId) },
      },
      select: { id: true, name: true },
    });
    const nameBy = new Map(productNames.map((p) => [p.id, p.name]));

    return {
      branchId,
      /** Día calendario agrupado (YYYY-MM-DD) según zona APP_TIMEZONE. */
      date: calendarDate,
      totals: agg,
      topProducts: topProducts.map((r) => ({
        productId: r.productId,
        name: nameBy.get(r.productId) ?? r.productId,
        qtySold: r._sum.quantity?.toString() ?? '0',
        revenue: r._sum.lineTotal?.toString() ?? '0',
      })),
    };
  }

  async reportMonthly(branchHeader: string | null, user: JwtPayloadUser, ym: string) {
    const { branchId } = await this.branch(branchHeader, user);
    if (!/^(\d{4})-(\d{2})$/.exec(ym)) throw new BadRequestException('Usa formato YYYY-MM');
    let start: Date;
    let end: Date;
    try {
      ({ start, end } = localMonthBoundsUtcFromYm(ym));
    } catch {
      throw new BadRequestException('Mes inválido');
    }

    const whereSale = {
      branchId,
      status: 'COMPLETED' as const,
      createdAt: { gte: start, lt: end },
    };

    const agg = await this.prisma.sale.aggregate({
      where: whereSale,
      _sum: { total: true, profit: true, costSold: true },
      _count: true,
    });

    return { branchId, month: ym, totals: agg };
  }

  async exportCsvMonth(branchHeader: string | null, user: JwtPayloadUser, ym: string): Promise<string> {
    const { branchId } = await this.branch(branchHeader, user);
    if (!/^(\d{4})-(\d{2})$/.exec(ym)) throw new BadRequestException('Usa formato YYYY-MM');
    let start: Date;
    let end: Date;
    try {
      ({ start, end } = localMonthBoundsUtcFromYm(ym));
    } catch {
      throw new BadRequestException('Mes inválido');
    }

    const rows = await this.prisma.sale.findMany({
      where: { branchId, status: 'COMPLETED', createdAt: { gte: start, lt: end } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        createdAt: true,
        total: true,
        profit: true,
        _count: { select: { items: true } },
      },
    });
    const out: string[] = ['id;fechaHoraTiendaISO;total;ganancia;lineas'];
    for (const s of rows) {
      out.push(
        `${s.id};${formatInstantInAppZone(s.createdAt)};${s.total};${s.profit};${s._count.items}`,
      );
    }
    return out.join('\n');
  }
}
