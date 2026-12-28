import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { AuthenticatedPrincipal } from '../tenants/tenant-context.service';
import { DEVELOPER_API_ACCOUNT_ALLOWED } from './allow-developer-api-account.decorator';

interface AuthenticatedAccountRequest extends Request {
  user?: AuthenticatedPrincipal;
}

@Injectable()
export class AccountScopeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedAccountRequest>();
    if (request.user?.accountType !== 'DEVELOPER_API') return true;

    const allowed = this.reflector.getAllAndOverride<boolean>(DEVELOPER_API_ACCOUNT_ALLOWED, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!allowed) {
      throw new ForbiddenException('This account only has access to the Developer API workspace');
    }
    return true;
  }
}
