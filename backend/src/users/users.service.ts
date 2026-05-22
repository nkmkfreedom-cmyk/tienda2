import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateUserDto } from './dto/create-user.dto';
import type { UpdateUserDto } from './dto/update-user.dto';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.user.findMany({
      select: {
        id: true,
        email: true,
        role: true,
        fullName: true,
        branchId: true,
        active: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(dto: CreateUserDto) {
    const email = dto.email.toLowerCase().trim();

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('Ese correo ya está registrado');
    }

    let branchId: string | null = dto.branchId ?? null;
    if (branchId) {
      const b = await this.prisma.branch.findUnique({ where: { id: branchId } });
      if (!b) throw new NotFoundException('Sucursal inválida');
    } else {
      branchId = null;
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);

    return this.prisma.user.create({
      data: {
        email,
        passwordHash,
        role: dto.role,
        branchId,
        fullName: dto.fullName?.trim() || undefined,
      },
      select: {
        id: true,
        email: true,
        role: true,
        fullName: true,
        branchId: true,
        active: true,
        createdAt: true,
      },
    });
  }

  /** `actorSub` evita desactivar la sesión desde la misma cuenta. */
  async update(actorSub: string, id: string, dto: UpdateUserDto) {
    const row = await this.prisma.user.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Usuario no encontrado');

    if (dto.active === false && actorSub === id) {
      throw new BadRequestException('No podés desactivar tu propia sesión desde aquí');
    }

    if (
      dto.branchId !== undefined &&
      dto.branchId !== null &&
      `${dto.branchId}`.trim() !== ''
    ) {
      const bid = dto.branchId as string;
      const b = await this.prisma.branch.findUnique({ where: { id: bid } });
      if (!b) throw new NotFoundException('Sucursal inválida');
    }

    const updates: {
      fullName?: string | null;
      role?: typeof row.role;
      active?: boolean;
      passwordHash?: string;
      branchId?: string | null;
    } = {};

    if (dto.fullName !== undefined) {
      const t = dto.fullName.trim();
      updates.fullName = t.length > 0 ? t : null;
    }
    if (dto.role !== undefined) updates.role = dto.role;
    if (dto.active !== undefined) updates.active = dto.active;

    const pwd = dto.password?.trim();
    if (pwd && pwd.length >= 6) {
      updates.passwordHash = await bcrypt.hash(pwd, 10);
    }

    if (dto.branchId !== undefined) {
      if (dto.branchId === null || `${dto.branchId}`.trim() === '') updates.branchId = null;
      else updates.branchId = dto.branchId as string;
    }

    return this.prisma.user.update({
      where: { id },
      data: updates,
      select: {
        id: true,
        email: true,
        role: true,
        fullName: true,
        branchId: true,
        active: true,
        createdAt: true,
      },
    });
  }
}
