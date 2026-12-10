import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsIn, IsString, MaxLength, MinLength } from 'class-validator';

export class RegisterDto {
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

  @ApiProperty()
  @IsString()
  @MaxLength(32)
  mobileNumber!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(100)
  businessType!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(100)
  country!: string;

  @ApiProperty()
  @IsIn(['Hindi', 'Marathi', 'English', 'Gujarati', 'Tamil', 'Telugu', 'Kannada', 'Bengali'])
  preferredLanguage!: string;
}
