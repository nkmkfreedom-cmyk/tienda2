import { Body, Controller, Get, Headers, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { Role } from '../common/constants/role';
import { IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';
import { CashShiftsService } from './cash-shifts.service';

export class OpenShiftDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0)
  openingFloatCash?: number;
}

export class CloseShiftDto {
  @IsOptional()
  @IsString()
  closingNote?: string;
}

@ApiTags('cash-shifts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('cash-shifts')
export class CashShiftsController {
  constructor(private readonly cash: CashShiftsService) {}

  @Roles(Role.ADMIN, Role.CASHIER)
  @Get('active')
  active(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
  ) {
    return this.cash.active(branchHeader ?? null, user);
  }

  @Roles(Role.ADMIN, Role.CASHIER)
  @Post('open')
  open(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
    @Body() dto: OpenShiftDto,
  ) {
    return this.cash.openShift(branchHeader ?? null, user, dto.openingFloatCash ?? 0);
  }

  @Roles(Role.ADMIN, Role.CASHIER)
  @Post('close')
  close(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
    @Body() dto: CloseShiftDto,
  ) {
    return this.cash.closeShift(branchHeader ?? null, user, dto);
  }
}
