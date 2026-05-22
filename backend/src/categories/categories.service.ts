import { Injectable, NotFoundException } from '@nestjs/common';
import { resolveActiveBranch } from '../common/branch/resolve-branch';
import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateCategoryDto } from './dto/create-category.dto';

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(branchHeader: string | null, user: JwtPayloadUser) {
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    return this.prisma.category.findMany({
      where: { branchId },
      orderBy: { name: 'asc' },
    });
  }

  async create(dto: CreateCategoryDto, branchHeader: string | null, user: JwtPayloadUser) {
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    return this.prisma.category.create({
      data: { branchId, name: dto.name },
    });
  }

  async rename(id: string, dto: CreateCategoryDto, branchHeader: string | null, user: JwtPayloadUser) {
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    await this.ensureOwn(id, branchId);
    return this.prisma.category.update({
      where: { id },
      data: { name: dto.name },
    });
  }

  async remove(id: string, branchHeader: string | null, user: JwtPayloadUser) {
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    await this.ensureOwn(id, branchId);
    await this.prisma.category.delete({ where: { id } });
  }

  private async ensureOwn(id: string, branchId: string) {
    const row = await this.prisma.category.findFirst({ where: { id, branchId } });
    if (!row) throw new NotFoundException('Categoría no encontrada');
  }
}
