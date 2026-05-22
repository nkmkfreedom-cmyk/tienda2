import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNumber,
  IsOptional,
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

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(64)
  @IsString({ each: true })
  excludedPromotionIds?: string[];
}
