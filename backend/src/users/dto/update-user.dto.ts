import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

const ROLES = ['ADMIN', 'CASHIER'] as const;

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsIn([...ROLES])
  role?: (typeof ROLES)[number];

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsString()
  @MinLength(6)
  password?: string;

  /** `null` quita sede asignada. Id Prisma de sucursal. Omitir campo = sin cambios. */
  @IsOptional()
  @ValidateIf((_o, v) => v !== null && v !== undefined && `${v}`.trim() !== '')
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  branchId?: string | null;
}
