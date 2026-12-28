import { ArrayMaxSize, ArrayNotEmpty, Equals, IsArray, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CreateApiCallBatchDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  audioId!: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  phoneNumbers!: string[];

  @Equals(true, { message: 'Confirm that every recipient has explicitly consented to this recorded-audio call' })
  consentConfirmed!: boolean;
}
