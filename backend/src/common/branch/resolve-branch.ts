import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export async function resolveActiveBranch(params: {
  prisma: PrismaService;
  user: { role: string; sub: string; branchId?: string | null };
  explicitBranchId?: string | null | undefined;
}): Promise<{ branchId: string }> {
  const userRow = await params.prisma.user.findUnique({
    where: { id: params.user.sub },
    select: { branchId: true, role: true },
  });

  const isAdmin = params.user.role === 'ADMIN';

  let branchId: string | null = null;

  if (!isAdmin) {
    branchId = userRow?.branchId ?? params.user.branchId ?? null;
  } else {
    const header = params.explicitBranchId?.trim();
    branchId = header || params.user.branchId || userRow?.branchId || null;
  }

  if (!branchId) {
    throw new BadRequestException(
      'Selecciona sucursal (header X-Branch-Id) o asigna una al usuario.',
    );
  }

  const branch = await params.prisma.branch.findUnique({ where: { id: branchId } });
  if (!branch) {
    throw new BadRequestException('Sucursal inválida');
  }
  return { branchId };
}
