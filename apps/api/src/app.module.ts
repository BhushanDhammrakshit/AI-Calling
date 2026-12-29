import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { CustomersModule } from './customers/customers.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { PrismaModule } from './prisma/prisma.module';
import { TenantsModule } from './tenants/tenants.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { CampaignsModule } from './campaigns/campaigns.module';
import { CallsModule } from './calls/calls.module';
import { ProvidersModule } from './providers/providers.module';
import { OperationsModule } from './operations/operations.module';
import { TeamModule } from './team/team.module';
import { AiTestModule } from './ai-test/ai-test.module';
import { ProfileModule } from './profile/profile.module';
import { AccountScopeGuard } from './auth/account-scope.guard';
import { AdminModule } from './admin/admin.module';

@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),
    PrismaModule,
    TenantsModule,
    AuthModule,
    CustomersModule,
    DashboardModule,
    CampaignsModule,
    CallsModule,
    ProvidersModule,
    OperationsModule,
    TeamModule,
    AiTestModule,
    ProfileModule,
    AdminModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: AccountScopeGuard },
  ],
})
export class AppModule {}
