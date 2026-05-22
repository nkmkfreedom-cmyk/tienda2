import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '../common/constants/role';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';
import { SalesService } from './sales.service';
import { CreateSaleDto } from './dto/create-sale.dto';

@ApiTags('sales')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('sales')
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Roles(Role.ADMIN, Role.CASHIER)
  @Post()
  checkout(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
    @Body() dto: CreateSaleDto,
  ) {
    return this.sales.checkout(branchHeader ?? null, user, dto);
  }

  @Roles(Role.ADMIN)
  @Get()
  history(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
    @Query('take') take?: string,
  ) {
    return this.sales.list(branchHeader ?? null, user, take ? Number(take) : 80);
  }

  @Roles(Role.ADMIN)
  @Get('report/daily')
  dailyReport(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
    @Query('date') date?: string,
  ) {
    return this.sales.reportDaily(branchHeader ?? null, user, date);
  }

  @Roles(Role.ADMIN)
  @Get('report/monthly')
  monthlyReport(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
    @Query('ym') ym: string,
  ) {
    return this.sales.reportMonthly(branchHeader ?? null, user, ym);
  }

  @Roles(Role.ADMIN)
  @Get('export/month.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="ventas-mes.csv"')
  csvMonth(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
    @Query('ym') ym: string,
  ): Promise<string> {
    return this.sales.exportCsvMonth(branchHeader ?? null, user, ym);
  }

  @Roles(Role.ADMIN)
  @Get(':id')
  detail(
    @Param('id') id: string,
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
  ) {
    return this.sales.detail(id, branchHeader ?? null, user);
  }
}
