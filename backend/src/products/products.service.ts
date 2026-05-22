import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '.prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import { resolveActiveBranch } from '../common/branch/resolve-branch';
import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateProductDto } from './dto/create-product.dto';
import type { UpdateProductDto } from './dto/update-product.dto';

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    branchHeader: string | null,
    user: JwtPayloadUser,
    q?: string,
    opts?: { take?: number; includeInactive?: boolean },
  ) {
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    const take = opts?.take ?? 200;
    const where: Prisma.ProductWhereInput = { branchId };
    if (!opts?.includeInactive) where.active = true;
    const qq = q?.trim();
    if (qq?.length) {
      const lower = qq.toLowerCase();
      where.OR = [{ name: { contains: lower } }, { sku: qq }, { barcode: qq }];
    }
    return this.prisma.product.findMany({
      where,
      take,
      include: { category: true },
      orderBy: { name: 'asc' },
    });
  }

  async getById(id: string, branchHeader: string | null, user: JwtPayloadUser) {
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    const p = await this.prisma.product.findFirst({
      where: { id, branchId },
      include: { category: true },
    });
    if (!p) throw new NotFoundException('Producto no encontrado');
    return p;
  }

  async create(dto: CreateProductDto, branchHeader: string | null, user: JwtPayloadUser) {
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    if (dto.categoryId) await this.ensureCategory(dto.categoryId, branchId);
    try {
      return await this.prisma.product.create({
        data: {
          branchId,
          sku: dto.sku.trim(),
          barcode: dto.barcode?.trim() || null,
          name: dto.name.trim(),
          salePrice: new Decimal(dto.salePrice),
          costPrice: new Decimal(dto.costPrice),
          stock: new Decimal(dto.stock),
          unit: dto.unit,
          brand: dto.brand?.trim() || null,
          categoryId: dto.categoryId ?? null,
          active: dto.active ?? true,
          minStock: new Decimal(dto.minStock),
        },
      });
    } catch {
      throw new BadRequestException('SKU o código duplicado en la sucursal');
    }
  }

  async update(
    id: string,
    dto: UpdateProductDto,
    branchHeader: string | null,
    user: JwtPayloadUser,
  ) {
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    await this.ensureProduct(id, branchId);
    if (dto.categoryId) await this.ensureCategory(dto.categoryId, branchId);
    try {
      return await this.prisma.product.update({
        where: { id },
        data: {
          sku: dto.sku?.trim(),
          barcode: dto.barcode === undefined ? undefined : dto.barcode?.trim() || null,
          name: dto.name?.trim(),
          salePrice:
            dto.salePrice === undefined ? undefined : new Decimal(dto.salePrice),
          costPrice:
            dto.costPrice === undefined ? undefined : new Decimal(dto.costPrice),
          stock: dto.stock === undefined ? undefined : new Decimal(dto.stock),
          unit: dto.unit,
          brand:
            dto.brand === undefined ? undefined : dto.brand ? dto.brand.trim() : null,
          categoryId: dto.categoryId === undefined ? undefined : dto.categoryId || null,
          active: dto.active,
          minStock: dto.minStock === undefined ? undefined : new Decimal(dto.minStock),
        },
      });
    } catch {
      throw new BadRequestException('No se pudo actualizar');
    }
  }

  async deactivate(id: string, branchHeader: string | null, user: JwtPayloadUser) {
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    await this.ensureProduct(id, branchId);
    return this.prisma.product.update({ where: { id }, data: { active: false } });
  }

  private async ensureProduct(id: string, branchId: string) {
    const p = await this.prisma.product.findFirst({ where: { id, branchId } });
    if (!p) throw new NotFoundException('Producto no encontrado');
  }

  private async ensureCategory(categoryId: string, branchId: string) {
    const cat = await this.prisma.category.findFirst({ where: { id: categoryId, branchId } });
    if (!cat) throw new BadRequestException('Categoría no pertenece a la sucursal');
  }
}
