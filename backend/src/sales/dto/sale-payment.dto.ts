import { PaymentMixType } from '.prisma/client';
import { Type } from 'class-transformer';
import { IsEnum, IsNumber, Min } from 'class-validator';

export class SalePaymentDto {
  @IsEnum(PaymentMixType)
  kind!: PaymentMixType;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0)
  amount!: number;
}
