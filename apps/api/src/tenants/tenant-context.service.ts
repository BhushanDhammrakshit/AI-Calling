import { Injectable, Scope } from '@nestjs/common';

export interface AuthenticatedPrincipal {
  sub: string;
  tenantId: string;
  role: string;
  permissions: string[];
  accountType?: 'BUSINESS' | 'DEVELOPER_API';
}

@Injectable({ scope: Scope.REQUEST })
export class TenantContextService {
  private principal: AuthenticatedPrincipal | null = null;

  setPrincipal(principal: AuthenticatedPrincipal): void {
    this.principal = principal;
  }

  get tenantId(): string {
    if (!this.principal) {
      throw new Error('Tenant context is not authenticated');
    }
    return this.principal.tenantId;
  }

  getPrincipal(): AuthenticatedPrincipal {
    if (!this.principal) {
      throw new Error('Tenant context is not authenticated');
    }
    return this.principal;
  }
}
