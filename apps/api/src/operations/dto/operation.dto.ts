import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsISO8601, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class CreateFollowUpDto {
  @ApiProperty()
  @IsString()
  customerId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  callId?: string;

  @ApiProperty()
  @IsISO8601()
  dueAt!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class UpdateFollowUpDto {
  @ApiProperty({ enum: ['PENDING', 'COMPLETED', 'CANCELLED'] })
  @IsIn(['PENDING', 'COMPLETED', 'CANCELLED'])
  status!: 'PENDING' | 'COMPLETED' | 'CANCELLED';
}

export class CreateCommitmentDto {
  @ApiProperty()
  @IsString()
  customerId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  callId?: string;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @ApiProperty()
  @IsISO8601()
  promisedAt!: string;
}

export class UpdateCommitmentDto {
  @ApiProperty({ enum: ['PENDING', 'PAID', 'MISSED', 'CANCELLED'] })
  @IsIn(['PENDING', 'PAID', 'MISSED', 'CANCELLED'])
  status!: 'PENDING' | 'PAID' | 'MISSED' | 'CANCELLED';
}
