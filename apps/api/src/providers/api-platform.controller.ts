import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { Public } from '../auth/public.decorator';
import { AllowDeveloperApiAccount } from '../auth/allow-developer-api-account.decorator';
import { AuthenticatedPrincipal } from '../tenants/tenant-context.service';
import { ApiPlatformService, ApiKeyPrincipal, UploadedAudio } from './api-platform.service';
import { ApiKeyGuard } from './api-key.guard';
import { CreateApiCallBatchDto } from './dto/create-api-call-batch.dto';
import { CreateDeveloperApiKeyDto } from './dto/create-developer-api-key.dto';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedPrincipal;
}

interface ApiKeyRequest extends Request {
  apiKey: ApiKeyPrincipal;
}

@ApiTags('Developer API')
@ApiBearerAuth()
@AllowDeveloperApiAccount()
@Controller('developer')
export class DeveloperApiController {
  constructor(private readonly api: ApiPlatformService) {}

  @Get('api-keys')
  listKeys(@Req() req: AuthenticatedRequest) {
    return this.api.listKeys(req.user.tenantId);
  }

  @Post('api-keys')
  createKey(@Req() req: AuthenticatedRequest, @Body() dto: CreateDeveloperApiKeyDto) {
    return this.api.createKey(req.user.tenantId, dto.name);
  }

  @Post('api-keys/:keyId/revoke')
  revokeKey(@Req() req: AuthenticatedRequest, @Param('keyId') keyId: string) {
    return this.api.revokeKey(req.user.tenantId, keyId);
  }

  @Get('audio')
  listAudio(@Req() req: AuthenticatedRequest) {
    return this.api.listAudio(req.user.tenantId);
  }

  @Post('audio')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  uploadAudio(@Req() req: AuthenticatedRequest, @UploadedFile() file?: UploadedAudio) {
    if (!file) throw new BadRequestException('Select an MP3 or WAV audio file');
    return this.api.uploadAudio(req.user.tenantId, file);
  }

  @Get('usage')
  getUsage(@Req() req: AuthenticatedRequest) {
    return this.api.getUsage(req.user.tenantId);
  }
}

@Public()
@UseGuards(ApiKeyGuard)
@ApiTags('Customer calling API')
@ApiBearerAuth()
@Controller('v1')
export class CustomerCallingApiController {
  constructor(private readonly api: ApiPlatformService) {}

  @Post('call-batches')
  @HttpCode(HttpStatus.ACCEPTED)
  createCallBatch(@Req() req: ApiKeyRequest, @Body() dto: CreateApiCallBatchDto) {
    return this.api.createApiBatch(
      req.apiKey,
      dto.audioId,
      dto.phoneNumbers,
      dto.consentConfirmed,
    );
  }

  @Get('call-batches/:batchId')
  getCallBatch(@Req() req: ApiKeyRequest, @Param('batchId') batchId: string) {
    return this.api.getApiBatch(req.apiKey, batchId);
  }
}
