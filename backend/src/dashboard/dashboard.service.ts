import { Injectable } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { resolveActiveBranch } from '../common/branch/resolve-branch';
import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(branchHeader: string | null, user: JwtPayloadUser) {
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });

    const base = new Date();
    base.setHours(0, 0, 0, 0);
    const dayEnd = new Date(base);
    dayEnd.setDate(dayEnd.getDate() + 1);

    const whereDay = {
      branchId,
      status: 'COMPLETED' as const,
      createdAt: { gte: base, lt: dayEnd },
    };

    const salesAgg = await this.prisma.sale.aggregate({
      where: whereDay,
      _sum: { total: true, profit: true },
      _count: true,
    });

    const products = await this.prisma.product.findMany({
      where: { branchId, active: true },
    });

    const lowCount = products.filter((r) =>
      new Decimal(r.stock.toString()).lessThan(new Decimal(r.minStock.toString())),
    ).length;

    const top = await this.prisma.saleItem.groupBy({
      by: ['productId'],
      where: { sale: whereDay },
      _sum: { quantity: true, lineTotal: true },
      orderBy: { _sum: { quantity: 'desc' } },
      take: 5,
    });

    const names = await this.prisma.product.findMany({
      where: {
        branchId,
        id: { in: top.map((x) => x.productId) },
      },
      select: { id: true, name: true },
    });
    const map = new Map(names.map((n) => [n.id, n.name]));

    const activity = await this.prisma.auditLog.findMany({
      where: { OR: [{ branchId }, { branchId: null }] },
      orderBy: { createdAt: 'desc' },
      take: 15,
    });

    return {
      branchId,
      salesToday: salesAgg,
      lowStockProducts: lowCount,
      topToday: top.map((t) => ({
        productId: t.productId,
        name: map.get(t.productId) ?? t.productId,
        qty: t._sum.quantity?.toString() ?? '0',
        revenue: t._sum.lineTotal?.toString() ?? '0',
      })),
      activity,
    };
  }
}
