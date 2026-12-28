import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { ApiKeyPrincipal, ApiPlatformService } from './api-platform.service';

interface ApiKeyRequest extends Request {
  apiKey: ApiKeyPrincipal;
}

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(private readonly api: ApiPlatformService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ApiKeyRequest>();
    const authorization = request.header('authorization') ?? '';
    const match = /^Bearer (pl_live_[A-Za-z0-9_-]+)$/.exec(authorization);
    if (!match) throw new UnauthorizedException('A valid API key is required');
    request.apiKey = await this.api.authenticateKey(match[1]);
    return true;
  }
}
