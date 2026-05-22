import { IsOptional, IsString, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateBranchDto {
  @ApiProperty({ example: 'Sede Centro' })

  @IsString()
  @MinLength(2)

  name!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  address?: string;
}
