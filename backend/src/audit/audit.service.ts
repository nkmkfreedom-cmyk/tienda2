import { ForbiddenException, Injectable } from '@nestjs/common';
import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';
import { Role } from '../common/constants/role';
import { resolveActiveBranch } from '../common/branch/resolve-branch';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async list(branchHeader: string | null, user: JwtPayloadUser, takeInput = 80) {
    if (user.role !== Role.ADMIN) {
      throw new ForbiddenException();
    }
    await resolveActiveBranch({
      prisma: this.prisma,
      user,
      explicitBranchId: branchHeader,
    });
    const take = Math.min(Math.max(takeInput, 1), 200);
    return this.prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take,
      include: { user: { select: { email: true } } },
    });
  }
}
