import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { resolveActiveBranch } from '../common/branch/resolve-branch';
import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class CashShiftsService {
  constructor(private readonly prisma: PrismaService) {}

  async active(branchHeader: string | null, user: JwtPayloadUser) {
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    return this.prisma.cashRegisterShift.findFirst({
      where: { branchId, closedAt: null },
      orderBy: { openedAt: 'desc' },
      include: { openedBy: { select: { email: true, fullName: true } } },
    });
  }

  async openShift(branchHeader: string | null, user: JwtPayloadUser, openingFloatCash = 0) {
    const { branchId } = await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    const open = await this.active(branchHeader, user);
    if (open) {
      throw new BadRequestException('Ya hay un turno abierto para esta sucursal');
    }
    return this.prisma.cashRegisterShift.create({
      data: {
        branchId,
        openedById: user.sub,
        openingFloatCash: new Decimal(openingFloatCash),
      },
    });
  }

  async closeShift(
    branchHeader: string | null,
    user: JwtPayloadUser,
    dto: { closingNote?: string },
  ) {
    const shift = await this.active(branchHeader, user);
    if (!shift) throw new NotFoundException('No hay turno abierto');
    await this.prisma.cashRegisterShift.update({
      where: { id: shift.id },
      data: { closedAt: new Date(), closingNote: dto.closingNote },
    });
    await this.prisma.auditLog.create({
      data: {
        branchId: shift.branchId,
        userId: user.sub,
        action: 'CASH_SHIFT_CLOSED',
        entityType: 'CashRegisterShift',
        entityId: shift.id,
        payload: dto as object,
      },
    });
    return this.prisma.cashRegisterShift.findUnique({ where: { id: shift.id } });
  }
}
