import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { TenantContextService, AuthenticatedPrincipal } from '../tenants/tenant-context.service';

interface JwtPayload {
  sub: string;
  tenantId: string;
  role: string;
  permissions?: string[];
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly tenantContext: TenantContextService) {
    const secret = process.env.JWT_ACCESS_SECRET;
    if (!secret) throw new Error('JWT_ACCESS_SECRET is not configured');
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secret,
    });
  }

  validate(payload: JwtPayload): AuthenticatedPrincipal {
    if (!payload.sub || !payload.tenantId) {
      throw new UnauthorizedException('Invalid access token');
    }
    const principal: AuthenticatedPrincipal = {
      sub: payload.sub,
      tenantId: payload.tenantId,
      role: payload.role,
      permissions: payload.permissions ?? [],
    };
    this.tenantContext.setPrincipal(principal);
    return principal;
  }
}
