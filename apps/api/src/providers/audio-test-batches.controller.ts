import { Body, Controller, Get, Param, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { Public } from '../auth/public.decorator';
import { AuthenticatedPrincipal } from '../tenants/tenant-context.service';
import { CreateAudioTestBatchDto } from './dto/create-audio-test-batch.dto';
import { verifyPlivoWebhook } from './plivo-signature';
import { AudioTestBatchesService } from './audio-test-batches.service';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}

@ApiTags('Audio test calls')
@ApiBearerAuth()
@Controller('providers/plivo/test-call-batches')
export class AudioTestBatchesController {
  constructor(private readonly batches: AudioTestBatchesService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.batches.listBatches(req.user.tenantId);
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateAudioTestBatchDto) {
    return this.batches.createBatch(
      req.user.tenantId,
      req.user.sub,
      dto.numbers,
      dto.consentConfirmed,
    );
  }

  @Get(':batchId')
  get(@Req() req: AuthenticatedRequest, @Param('batchId') batchId: string) {
    return this.batches.getBatch(req.user.tenantId, batchId);
  }

  @Post(':batchId/start-next')
  startNext(@Req() req: AuthenticatedRequest, @Param('batchId') batchId: string) {
    return this.batches.startNext(req.user.tenantId, batchId);
  }

  @Public()
  @Post('status')
  providerStatus(
    @Req() request: Request,
    @Query('testCallId') testCallId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const authToken = process.env.PLIVO_AUTH_TOKEN;
    if (!testCallId || !authToken || !verifyPlivoWebhook(request, 'POST', body, authToken)) {
      throw new UnauthorizedException('Invalid provider callback signature');
    }
    return this.batches.recordProviderStatus(testCallId, body);
  }
}
