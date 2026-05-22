import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { resolveActiveBranch } from '../common/branch/resolve-branch';
import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';

import type { Prisma } from '.prisma/client';
import type { CreatePromotionDto } from './dto/create-promotion.dto';
import type { UpdatePromotionDto } from './dto/update-promotion.dto';
import type { PreviewPromotionsDto } from './dto/preview-promotions.dto';
import { PromotionEngineService } from './promotion-engine.service';

@Injectable()
export class PromotionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: PromotionEngineService,
  ) {}

  list(branchHeader: string | null, user: JwtPayloadUser) {
    return this.branchWrap(branchHeader, user).then(({ branchId }) =>
      this.prisma.promotion.findMany({
        where: { branchId },
        orderBy: [{ priority: 'desc' }, { name: 'asc' }],
      }),
    );
  }

  async getOne(id: string, branchHeader: string | null, user: JwtPayloadUser) {
    const { branchId } = await this.branchWrap(branchHeader, user);
    const row = await this.prisma.promotion.findFirst({ where: { id, branchId } });
    if (!row) throw new NotFoundException();
    return row;
  }

  async create(branchHeader: string | null, user: JwtPayloadUser, dto: CreatePromotionDto) {
    if (user.role !== 'ADMIN') throw new BadRequestException();
    const { branchId } = await this.branchWrap(branchHeader, user);
    return this.prisma.promotion.create({
      data: {
        branchId,
        name: dto.name.trim(),
        description: dto.description?.trim(),
        kind: dto.kind,
        priority: dto.priority,
        active: dto.active,
        startsAt: new Date(dto.startsAt),
        endsAt: new Date(dto.endsAt),
        ruleJson: dto.ruleJson as Prisma.InputJsonValue,
      },
    });
  }

  async update(id: string, branchHeader: string | null, user: JwtPayloadUser, dto: UpdatePromotionDto) {
    if (user.role !== 'ADMIN') throw new BadRequestException();
    await this.branchWrap(branchHeader, user);
    await this.getOne(id, branchHeader, user);
    return this.prisma.promotion.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        description: dto.description === undefined ? undefined : dto.description?.trim(),
        kind: dto.kind,
        priority: dto.priority,
        active: dto.active,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : undefined,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : undefined,
        ruleJson:
          dto.ruleJson === undefined ? undefined : (dto.ruleJson as Prisma.InputJsonValue),
      },
    });
  }

  async remove(id: string, branchHeader: string | null, user: JwtPayloadUser) {
    if (user.role !== 'ADMIN') throw new BadRequestException();
    await this.getOne(id, branchHeader, user);
    await this.prisma.promotion.delete({ where: { id } });
  }

  async preview(branchHeader: string | null, user: JwtPayloadUser, dto: PreviewPromotionsDto) {
    const { branchId } = await this.branchWrap(branchHeader, user);
    const ids = [...new Set(dto.lines.map((l) => l.productId))];
    const products = await this.prisma.product.findMany({
      where: { branchId, id: { in: ids }, active: true },
    });
    if (products.length !== ids.length) {
      throw new BadRequestException('Productos incompletos o inactivos');
    }
    const promotions = await this.prisma.promotion.findMany({
      where: { branchId },
    });

    const res = this.engine.evaluateSync({
      products,
      promotions,
      cart: dto.lines,
      excludedPromotionIds: dto.excludedPromotionIds,
    });

    return {
      subtotalCatalog: res.subtotalCatalog.toString(),
      discountPromotions: res.discountPromotions.toString(),
      applications: res.applications.map((a) => ({
        promotionId: a.promotionId,
        promotionName: a.promotionName,
        discount: a.discount.toString(),
      })),
      lines: res.catalogLines.map((l) => ({
        ...l,
        quantity: l.quantity.toString(),
        catalogLine: l.catalogLine.toString(),
        saleUnit: l.saleUnit.toString(),
      })),
      totalDue: res.subtotalCatalog.minus(res.discountPromotions).toString(),
    };
  }

  private async branchWrap(header: string | null, user: JwtPayloadUser) {
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: header,
    });
    return { branchId };
  }
}
