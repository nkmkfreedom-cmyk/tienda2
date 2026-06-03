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
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { Role } from '../common/constants/role';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { JwtPayloadUser } from '../common/decorators/current-user.decorator';
import { ProductsService } from './products.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { PRODUCT_IMAGE_MAX_BYTES } from './product-image.util';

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
  @Post(':id/image')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { image: { type: 'string', format: 'binary' } },
    },
  })
  @UseInterceptors(
    FileInterceptor('image', {
      storage: memoryStorage(),
      limits: { fileSize: PRODUCT_IMAGE_MAX_BYTES },
    }),
  )
  uploadImage(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
  ) {
    return this.products.uploadImage(id, file, branchHeader ?? null, user);
  }

  @Roles(Role.ADMIN)
  @Delete(':id/image')
  removeImage(
    @Param('id') id: string,
    @Headers('x-branch-id') branchHeader: string | undefined,
    @CurrentUser() user: JwtPayloadUser,
  ) {
    return this.products.removeImage(id, branchHeader ?? null, user);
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
