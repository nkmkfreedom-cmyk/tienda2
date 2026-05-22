import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '../common/constants/role';
import { BranchesService } from '@app/branches/branches.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';

import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';
import { CreateBranchDto } from './dto/create-branch.dto';

@ApiTags('branches')

@ApiBearerAuth()

@UseGuards(JwtAuthGuard, RolesGuard)

@Controller('branches')
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @Roles(Role.ADMIN, Role.CASHIER)
  @Get()
  accessible(@CurrentUser() user: JwtPayloadUser) {
    return this.branches.accessible(user);
  }

  @Roles(Role.ADMIN)
  @Post()
  create(@Body() dto: CreateBranchDto) {
    return this.branches.create(dto);
  }
}
