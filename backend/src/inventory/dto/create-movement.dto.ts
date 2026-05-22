import { MovementType } from '.prisma/client';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  Min,
  ValidateIf,
} from 'class-validator';

export class CreateMovementDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  productId!: string;

  @IsEnum(MovementType)
  type!: MovementType;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0)
  quantity!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reference?: string;

  @ApiPropertyOptional({
    description: 'Costo total facturado de la compra (obligatorio si type = IN_PURCHASE)',
  })
  @ValidateIf((o: CreateMovementDto) => o.type === MovementType.IN_PURCHASE)
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001, {
    message: 'Indica el costo total pagado por esta entrada (valor mayor a cero)',
  })
  purchaseCostTotal?: number;
}
