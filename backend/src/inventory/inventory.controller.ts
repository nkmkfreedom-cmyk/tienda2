import {
  Body,
  Controller,
  Get,
  Headers,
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
import { InventoryService } from './inventory.service';
import { CreateMovementDto } from './dto/create-movement.dto';

@ApiTags('inventory')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Roles(Role.ADMIN)
  @Get('investment')
  investment(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
  ) {
    return this.inventory.investmentValuation(branchHeader ?? null, user);
  }

  @Roles(Role.ADMIN)
  @Get('movements')
  history(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
    @Query('productId') productId?: string,
  ) {
    return this.inventory.movements(branchHeader ?? null, user, productId);
  }

  @Roles(Role.ADMIN, Role.CASHIER)
  @Get('low-stock')
  lowStock(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
  ) {
    return this.inventory.lowStock(branchHeader ?? null, user);
  }

  @Roles(Role.ADMIN)
  @Post('movements')
  move(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
    @Body() dto: CreateMovementDto,
  ) {
    return this.inventory.registerMovement(branchHeader ?? null, user, dto);
  }
}
