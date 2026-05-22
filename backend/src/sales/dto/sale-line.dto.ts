import { Type } from 'class-transformer';
import { IsNumber, IsString, MaxLength, MinLength, Min } from 'class-validator';

/** Línea de venta: `productId` es el id Prisma (p. ej. `cuid`), no UUID. */
export class SaleLineDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  productId!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  quantity!: number;
}
