import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '../common/constants/role';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';
import { PromotionsService } from './promotions.service';
import { CreatePromotionDto } from './dto/create-promotion.dto';
import { UpdatePromotionDto } from './dto/update-promotion.dto';
import { PreviewPromotionsDto } from './dto/preview-promotions.dto';

@ApiTags('promotions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('promotions')
export class PromotionsController {
  constructor(private readonly svc: PromotionsService) {}

  @Roles(Role.ADMIN, Role.CASHIER)
  @Post('preview')
  preview(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
    @Body() dto: PreviewPromotionsDto,
  ) {
    return this.svc.preview(branchHeader ?? null, user, dto);
  }

  @Roles(Role.ADMIN)
  @Get()
  list(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
  ) {
    return this.svc.list(branchHeader ?? null, user);
  }

  @Roles(Role.ADMIN)
  @Post()
  create(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
    @Body() dto: CreatePromotionDto,
  ) {
    return this.svc.create(branchHeader ?? null, user, dto);
  }

  @Roles(Role.ADMIN)
  @Patch(':id')
  patch(
    @Param('id') id: string,
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
    @Body() dto: UpdatePromotionDto,
  ) {
    return this.svc.update(id, branchHeader ?? null, user, dto);
  }

  @Roles(Role.ADMIN)
  @Delete(':id')
  remove(
    @Param('id') id: string,
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
  ) {
    return this.svc.remove(id, branchHeader ?? null, user);
  }

  @Roles(Role.ADMIN)
  @Get(':id')
  getOne(
    @Param('id') id: string,
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
  ) {
    return this.svc.getOne(id, branchHeader ?? null, user);
  }
}
