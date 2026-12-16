import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsIn, IsISO8601, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { Transform } from 'class-transformer';

export class CreateCustomerDto {
  @ApiProperty()
  @IsString()
  @MaxLength(200)
  customerName!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(32)
  mobileNumber!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  email?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  preferredLanguage?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  contractNumber?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  purchaseDescription?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (value === null || value === undefined ? value : Number(value)))
  @IsNumber()
  @Min(0)
  contractAmount?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (value === null || value === undefined ? value : Number(value)))
  @IsNumber()
  @Min(0)
  pendingAmount?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601()
  dueDate?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['PENDING', 'PROMISE_TO_PAY', 'PAID', 'AWAITING_VERIFICATION', 'DISPUTED', 'REFUSED'])
  paymentStatus?: 'PENDING' | 'PROMISE_TO_PAY' | 'PAID' | 'AWAITING_VERIFICATION' | 'DISPUTED' | 'REFUSED';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customerNotes?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['UNVERIFIED', 'CONSENTED', 'OPTED_OUT'])
  consentStatus?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  consentSource?: string | null;
}
