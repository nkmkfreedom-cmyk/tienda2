import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '.prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import { writeFileSync } from 'fs';
import { join } from 'path';
import { resolveActiveBranch } from '../common/branch/resolve-branch';
import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateProductDto } from './dto/create-product.dto';
import type { UpdateProductDto } from './dto/update-product.dto';
import {
  deleteProductImageFiles,
  extForImageMime,
  isAllowedImageMime,
  productUploadsDir,
  PRODUCT_IMAGE_MAX_BYTES,
  publicProductImagePath,
} from './product-image.util';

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
      where.OR = [
        { name: { contains: qq } },
        { sku: { contains: qq } },
        { barcode: { contains: qq } },
      ];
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
          imageUrl: dto.imageUrl === undefined ? undefined : dto.imageUrl?.trim() || null,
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
          imageUrl:
            dto.imageUrl === undefined ? undefined : dto.imageUrl?.trim() || null,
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

  async uploadImage(
    id: string,
    file: Express.Multer.File | undefined,
    branchHeader: string | null,
    user: JwtPayloadUser,
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Archivo de imagen requerido');
    }
    if (file.size > PRODUCT_IMAGE_MAX_BYTES) {
      throw new BadRequestException('La imagen no puede superar 2 MB');
    }
    if (!isAllowedImageMime(file.mimetype)) {
      throw new BadRequestException('Formato no permitido (usa JPG, PNG, WebP o GIF)');
    }
    const ext = extForImageMime(file.mimetype);
    if (!ext) throw new BadRequestException('Formato no permitido');

    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    await this.ensureProduct(id, branchId);

    deleteProductImageFiles(id);
    const dir = productUploadsDir();
    const filename = `${id}${ext}`;
    writeFileSync(join(dir, filename), file.buffer);

    const imageUrl = publicProductImagePath(id, ext);
    return this.prisma.product.update({
      where: { id },
      data: { imageUrl },
      include: { category: true },
    });
  }

  async removeImage(id: string, branchHeader: string | null, user: JwtPayloadUser) {
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    await this.ensureProduct(id, branchId);
    deleteProductImageFiles(id);
    return this.prisma.product.update({
      where: { id },
      data: { imageUrl: null },
      include: { category: true },
    });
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
