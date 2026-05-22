import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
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
import { ProductsService } from './products.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';

@ApiTags('products')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Roles(Role.ADMIN, Role.CASHIER)
  @Get()
  list(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
    @Query('q') q?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    const inactive = includeInactive === '1' || includeInactive === 'true';

    return this.products.list(branchHeader ?? null, user, q, {
      includeInactive: inactive && user.role === Role.ADMIN,
    });
  }

  @Roles(Role.ADMIN, Role.CASHIER)
  @Get(':id')
  getOne(
    @Param('id') id: string,
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
  ) {
    return this.products.getById(id, branchHeader ?? null, user);
  }

  @Roles(Role.ADMIN)
  @Post()
  create(
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
    @Body() dto: CreateProductDto,
  ) {
    return this.products.create(dto, branchHeader ?? null, user);
  }

  @Roles(Role.ADMIN)
  @Patch(':id')
  patch(
    @Param('id') id: string,
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
    @Body() dto: UpdateProductDto,
  ) {
    return this.products.update(id, dto, branchHeader ?? null, user);
  }

  @Roles(Role.ADMIN)
  @Delete(':id')
  remove(
    @Param('id') id: string,
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
  ) {
    return this.products.deactivate(id, branchHeader ?? null, user);
  }
}
