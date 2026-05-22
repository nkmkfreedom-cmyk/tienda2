import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: process.env.JWT_SECRET ?? 'change-me',
    });
  }

  async validate(payload: {
    sub: string;
    email: string;
    role: string;
    branchId: string | null;
  }): Promise<JwtPayloadUser> {
    if (!payload?.sub) {
      throw new UnauthorizedException();
    }

    /** Evita FK en ventas cuando el JWT es antiguo y el usuario ya no existe (p. ej. tras `db seed` / reset). */
    const row = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, role: true, branchId: true, active: true },
    });
    if (!row?.active) {
      throw new UnauthorizedException(
        'Sesión inválida: vuelve a iniciar sesión (el usuario puede haber sido borrado o desactivado).',
      );
    }

    return {
      sub: row.id,
      email: row.email,
      role: row.role,
      branchId: payload.branchId ?? row.branchId ?? null,
    };
  }
}
