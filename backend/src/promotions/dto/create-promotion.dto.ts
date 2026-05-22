import { PromotionKind } from '.prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Min,
  MinLength,
} from 'class-validator';

export class CreatePromotionDto {
  @IsString()
  @MinLength(2)
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsEnum(PromotionKind)
  kind!: PromotionKind;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  priority!: number;

  @Type(() => Boolean)
  @IsBoolean()
  active!: boolean;

  @IsString()
  startsAt!: string;

  @IsString()
  endsAt!: string;

  @IsObject()
  ruleJson!: Record<string, unknown>;
}
