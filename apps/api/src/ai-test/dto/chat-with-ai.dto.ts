import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class AiTestMessageDto {
  @ApiProperty({ enum: ['user', 'assistant'] })
  @IsIn(['user', 'assistant'])
  role!: 'user' | 'assistant';

  @ApiProperty({ maxLength: 2000 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  content!: string;
}

export class ChatWithAiDto {
  @ApiProperty({ maxLength: 100 })
  @IsString()
  @MaxLength(100)
  customerId!: string;

  @ApiPropertyOptional({ maxLength: 5000 })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  knowledgeBase?: string;

  @ApiProperty({ type: [AiTestMessageDto], maxItems: 20 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => AiTestMessageDto)
  messages!: AiTestMessageDto[];
}

export class SpeechDto {
  @ApiProperty({ maxLength: 2000 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  text!: string;

  @ApiProperty({ enum: ['Hindi', 'Marathi', 'English', 'Gujarati', 'Tamil', 'Telugu', 'Kannada', 'Bengali'] })
  @IsIn(['Hindi', 'Marathi', 'English', 'Gujarati', 'Tamil', 'Telugu', 'Kannada', 'Bengali'])
  language!: string;
}
