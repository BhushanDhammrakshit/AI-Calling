import { IsEmail, IsIn, IsString, MaxLength } from 'class-validator';

const languages = ['Hindi', 'Marathi', 'English', 'Gujarati', 'Tamil', 'Telugu', 'Kannada', 'Bengali'];

export class UpdateProfileDto {
  @IsString()
  @MaxLength(200)
  businessName!: string;

  @IsString()
  @MaxLength(100)
  businessType!: string;

  @IsString()
  @MaxLength(100)
  country!: string;

  @IsIn(languages)
  preferredLanguage!: string;

  @IsString()
  @MaxLength(100)
  ownerName!: string;

  @IsEmail()
  @MaxLength(254)
  ownerEmail!: string;

  @IsString()
  @MaxLength(32)
  ownerMobile!: string;
}
