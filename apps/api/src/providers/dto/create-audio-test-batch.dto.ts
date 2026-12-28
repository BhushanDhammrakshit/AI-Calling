import { ArrayNotEmpty, Equals, IsArray, IsString, MaxLength } from 'class-validator';

export class CreateAudioTestBatchDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  numbers!: string[];

  @Equals(true, { message: 'Confirm that every recipient has explicitly consented to this recorded-audio call' })
  consentConfirmed!: boolean;
}
