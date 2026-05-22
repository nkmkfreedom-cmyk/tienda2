import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { Decimal } from '@prisma/client/runtime/library';
import { MovementType } from '.prisma/client';
import { resolveActiveBranch } from '../common/branch/resolve-branch';
import type { CreateMovementDto } from './dto/create-movement.dto';

const rndMoney = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  async movements(branchHeader: string | null, user: JwtPayloadUser, productId?: string) {
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    return this.prisma.inventoryMovement.findMany({
      where: { branchId, ...(productId ? { productId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { product: { select: { name: true, sku: true } } },
    });
  }

  async lowStock(branchHeader: string | null, user: JwtPayloadUser) {
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    const rows = await this.prisma.product.findMany({
      where: { branchId, active: true },
      include: { category: true },
    });
    return rows.filter((r) =>
      new Decimal(r.stock.toString()).lessThan(new Decimal(r.minStock.toString())),
    );
  }

  async investmentValuation(branchHeader: string | null, user: JwtPayloadUser) {
    if (user.role !== 'ADMIN') throw new ForbiddenException();
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    const productRows = await this.prisma.product.findMany({
      where: { branchId },
      orderBy: [{ name: 'asc' }],
      select: {
        id: true,
        sku: true,
        name: true,
        stock: true,
        costPrice: true,
        active: true,
      },
    });
    let total = new Decimal(0);
    const products = productRows.map((p) => {
      const st = new Decimal(p.stock.toString());
      const cp = new Decimal(p.costPrice.toString());
      const lineTotal = rndMoney(st.mul(cp));
      total = total.plus(lineTotal);
      return {
        productId: p.id,
        sku: p.sku,
        name: p.name,
        active: p.active,
        stock: p.stock.toString(),
        unitCostPrice: cp.toString(),
        lineTotalCostValue: lineTotal.toFixed(2),
      };
    });
    return {
      branchId,
      totalInvestmentCost: rndMoney(total).toFixed(2),
      products,
    };
  }

  async registerMovement(branchHeader: string | null, user: JwtPayloadUser, dto: CreateMovementDto) {
    if (user.role !== 'ADMIN') throw new ForbiddenException();
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    if (dto.type === ('OUT_SALE' as MovementType)) {
      throw new BadRequestException('Movimiento reservado a ventas');
    }

    const q = new Decimal(dto.quantity);
    if (!(q.gt(0))) throw new BadRequestException('Cantidad debe ser mayor a cero');

    return this.prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: dto.productId, branchId },
      });
      if (!product) throw new NotFoundException('Producto');

      let delta = new Decimal(0);
      switch (dto.type as MovementType) {
        case 'IN_PURCHASE':
        case 'IN_ADJUSTMENT':
          delta = q;
          break;
        case 'OUT_ADJUSTMENT':
        case 'OUT_WASTE':
          delta = q.neg();
          break;
        default:
          throw new BadRequestException('Tipo de movimiento');
      }

      const newStock = new Decimal(product.stock.toString()).plus(delta);
      if (newStock.lessThan(0)) {
        throw new BadRequestException('Stock insuficiente');
      }

      let movementCostTotal: Decimal | undefined;
      let newUnitCostPrice: Decimal | undefined;
      if (dto.type === ('IN_PURCHASE' as MovementType)) {
        const raw = dto.purchaseCostTotal;
        if (raw == null || !Number.isFinite(raw)) {
          throw new BadRequestException('Indica el costo total pagado por esta compra');
        }
        const totalCost = new Decimal(raw);
        if (!totalCost.gt(0)) {
          throw new BadRequestException('El costo total de compra debe ser mayor a cero');
        }
        movementCostTotal = totalCost.toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
        newUnitCostPrice = totalCost.div(q).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
      }

      await tx.inventoryMovement.create({
        data: {
          branchId,
          productId: product.id,
          type: dto.type,
          quantity: q,
          movementCostTotal: movementCostTotal ?? null,
          note: dto.note,
          reference: dto.reference,
          createdById: user.sub,
        },
      });

      return tx.product.update({
        where: { id: product.id },
        data: {
          stock: newStock,
          ...(newUnitCostPrice ? { costPrice: newUnitCostPrice } : {}),
        },
      });
    });
  }
}
