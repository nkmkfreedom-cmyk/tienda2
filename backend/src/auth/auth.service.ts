import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';
import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase().trim() },
      include: { branch: true },
    });
    if (!user?.active) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const ok = await bcrypt.compare(dto.password, user.passwordHash);
    if (!ok) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const branchId = dto.branchId ?? user.branchId;
    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      branchId,
    };

    return {
      access_token: this.jwt.sign(payload),
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        fullName: user.fullName,
        branchId,
        branchName: user.branch?.name ?? null,
      },
    };
  }

  async resolveBranchForRequest(user: JwtPayloadUser): Promise<string | null> {
    if (user.role === 'ADMIN' && user.branchId) {
      const b = await this.prisma.branch.findUnique({ where: { id: user.branchId } });
      return b?.id ?? null;
    }
    const full = await this.prisma.user.findUnique({
      where: { id: user.sub },
      select: { branchId: true },
    });
    return full?.branchId ?? user.branchId ?? null;
  }
}
