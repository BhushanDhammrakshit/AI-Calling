import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

export class RegisterDto {
  @ApiPropertyOptional({ enum: ['BUSINESS', 'DEVELOPER_API'], default: 'BUSINESS' })
  @IsOptional()
  @IsIn(['BUSINESS', 'DEVELOPER_API'])
  accountType?: 'BUSINESS' | 'DEVELOPER_API';

  @ApiProperty()
  @IsString()
  @MaxLength(200)
  businessName!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(100)
  ownerName!: string;

  @ApiProperty()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;

  @ApiPropertyOptional()
  @ValidateIf((dto: RegisterDto) => dto.accountType !== 'DEVELOPER_API')
  @IsString()
  @MaxLength(32)
  mobileNumber?: string;

  @ApiPropertyOptional()
  @ValidateIf((dto: RegisterDto) => dto.accountType !== 'DEVELOPER_API')
  @IsString()
  @MaxLength(100)
  businessType?: string;

  @ApiPropertyOptional()
  @ValidateIf((dto: RegisterDto) => dto.accountType !== 'DEVELOPER_API')
  @IsString()
  @MaxLength(100)
  country?: string;

  @ApiPropertyOptional()
  @ValidateIf((dto: RegisterDto) => dto.accountType !== 'DEVELOPER_API')
  @IsIn(['Hindi', 'Marathi', 'English', 'Gujarati', 'Tamil', 'Telugu', 'Kannada', 'Bengali'])
  preferredLanguage?: string;
}
