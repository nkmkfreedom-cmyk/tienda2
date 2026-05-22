import { Injectable } from '@nestjs/common';

import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';

import { PrismaService } from '../prisma/prisma.service';

import type { CreateBranchDto } from './dto/create-branch.dto';

@Injectable()
export class BranchesService {

  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateBranchDto) {
    return this.prisma.branch.create({ data: { name: dto.name, address: dto.address } });
  }

  accessible(user: JwtPayloadUser) {
    if (user.role === 'ADMIN') {
      return this.prisma.branch.findMany({ orderBy: { createdAt: 'asc' } });

    }


    if (!user.branchId) {
      return Promise.resolve([]);
    }


    return this.prisma.branch.findMany({
      where: { id: user.branchId },
      orderBy: { createdAt: 'asc' },


    });
  }


}
