import { Body, Controller, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { AuthenticatedPrincipal } from '../tenants/tenant-context.service';
import { AiTestService } from './ai-test.service';
import { ChatWithAiDto } from './dto/chat-with-ai.dto';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}

@ApiTags('AI Test')
@ApiBearerAuth()
@Controller('ai-test')
export class AiTestController {
  constructor(private readonly aiTest: AiTestService) {}

  @Post('chat')
  chat(@Req() req: AuthenticatedRequest, @Body() dto: ChatWithAiDto) {
    return this.aiTest.chat(req.user.tenantId, dto);
  }
}
