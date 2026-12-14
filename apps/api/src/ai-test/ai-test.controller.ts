import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { AuthenticatedPrincipal } from '../tenants/tenant-context.service';
import { AiTestService } from './ai-test.service';
import {
  ChatWithAiDto,
  FinishAiTestDto,
  SpeechDto,
  StartAiTestDto,
} from './dto/chat-with-ai.dto';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}

@ApiTags('AI Test')
@ApiBearerAuth()
@Controller('ai-test')
export class AiTestController {
  constructor(private readonly aiTest: AiTestService) {}

  @Get('calls')
  calls(@Req() req: AuthenticatedRequest) {
    return this.aiTest.findTestCalls(req.user.tenantId);
  }

  @Post('start')
  start(@Req() req: AuthenticatedRequest, @Body() dto: StartAiTestDto) {
    return this.aiTest.start(req.user.tenantId, dto);
  }

  @Post('chat')
  chat(@Req() req: AuthenticatedRequest, @Body() dto: ChatWithAiDto) {
    return this.aiTest.chat(req.user.tenantId, dto);
  }

  @Post('speech')
  speech(@Body() dto: SpeechDto) {
    return this.aiTest.speech(dto);
  }

  @Post('finish')
  finish(@Req() req: AuthenticatedRequest, @Body() dto: FinishAiTestDto) {
    return this.aiTest.finish(req.user.tenantId, dto);
  }
}
