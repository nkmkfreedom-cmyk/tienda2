import { IsEmail, IsOptional, IsString, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class LoginDto {
  @ApiProperty({ example: 'admin@tienda.demo' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'Admin123!' })
  @IsString()
  @MinLength(4)
  password!: string;

  /** Sucursal para operadores multi-sede (opcional; por defecto la del usuario) */
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  branchId?: string;
}
