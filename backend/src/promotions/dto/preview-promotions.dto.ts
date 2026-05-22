import { Type } from 'class-transformer';
import {
  IsArray,
  IsNumber,
  IsString,
  MaxLength,
  MinLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class CartLinePreviewDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  productId!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  quantity!: number;
}

export class PreviewPromotionsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CartLinePreviewDto)
  lines!: CartLinePreviewDto[];
}
