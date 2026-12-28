import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'crypto';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import { RegisterDto } from './dto/register.dto';
import { AcceptInvitationDto } from './dto/accept-invitation.dto';
import { AuthenticatedPrincipal } from '../tenants/tenant-context.service';

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async register(dto: RegisterDto): Promise<Tokens & { tenantId: string }> {
    const accountType = dto.accountType ?? 'BUSINESS';
    const normalizedEmail = dto.email.trim().toLowerCase();
    const existingUser = await this.prisma.user.findFirst({
      where: { email: normalizedEmail, deletedAt: null },
      select: { id: true },
    });
    if (existingUser) throw new ConflictException('An account with this email already exists');
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });

    const baseSlug =
      dto.businessName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || 'business';
    const slug = await this.uniqueSlug(baseSlug);

    const result = await this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: dto.businessName,
          slug,
          businessType: dto.businessType ?? 'Developer API',
          country: dto.country ?? 'India',
          preferredLanguage: dto.preferredLanguage ?? 'English',
          accountType,
        },
      });
      const ownerRole =
        (await tx.role.findUnique({ where: { name: 'Business Owner' } })) ??
        (await tx.role.create({ data: { name: 'Business Owner' } }));
      const user = await tx.user.create({
        data: {
          tenantId: tenant.id,
          roleId: ownerRole.id,
          name: dto.ownerName,
          email: normalizedEmail,
          mobileNumber: dto.mobileNumber ?? null,
          passwordHash,
        },
      });
      return { tenant, user };
    });

    return {
      tenantId: result.tenant.id,
      ...(await this.issueTokens({
        sub: result.user.id,
        tenantId: result.tenant.id,
        role: 'Business Owner',
        permissions: accountType === 'DEVELOPER_API'
          ? ['developer-api:*']
          : ['customers:*', 'agents:*', 'campaigns:*', 'calls:*', 'billing:*'],
        accountType,
      })),
    };
  }

  async acceptInvitation(dto: AcceptInvitationDto): Promise<Tokens> {
    const tokenHash = this.hashToken(dto.token);
    const now = new Date();
    const invitation = await this.prisma.teamInvitation.findUnique({
      where: { tokenHash },
      include: { role: true, tenant: { select: { accountType: true } } },
    });
    if (!invitation || invitation.acceptedAt || invitation.expiresAt <= now) {
      throw new UnauthorizedException('Invitation is invalid or expired');
    }

    const existingUser = await this.prisma.user.findFirst({
      where: { email: invitation.email, deletedAt: null },
      select: { id: true },
    });
    if (existingUser) throw new ConflictException('An account with this email already exists');

    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const user = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.teamInvitation.updateMany({
        where: { id: invitation.id, acceptedAt: null, expiresAt: { gt: now } },
        data: { acceptedAt: now },
      });
      if (claimed.count !== 1) throw new UnauthorizedException('Invitation is invalid or expired');
      return tx.user.create({
        data: {
          tenantId: invitation.tenantId,
          roleId: invitation.roleId,
          name: invitation.name,
          email: invitation.email,
          mobileNumber: invitation.mobileNumber,
          passwordHash,
        },
      });
    });

    const permissions = await this.prisma.permission.findMany({
      where: { roles: { some: { roleId: invitation.roleId } } },
      select: { key: true },
    });
    return this.issueTokens({
      sub: user.id,
      tenantId: user.tenantId,
      role: invitation.role.name,
      permissions: permissions.map((permission) => permission.key),
      accountType: invitation.tenant.accountType,
    });
  }

  async login(email: string, password: string): Promise<Tokens> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: { email: normalizedEmail, deletedAt: null },
      include: { role: true, tenant: true },
    });
    if (!user || user.status !== 'ACTIVE' || user.tenant.status !== 'ACTIVE') {
      throw new UnauthorizedException('Invalid credentials');
    }
    if (!(await argon2.verify(user.passwordHash, password))) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const permissions = await this.prisma.permission.findMany({
      where: { roles: { some: { roleId: user.roleId } } },
      select: { key: true },
    });

    return this.issueTokens({
      sub: user.id,
      tenantId: user.tenantId,
      role: user.role.name,
      permissions: permissions.map((permission) => permission.key),
      accountType: user.tenant.accountType,
    });
  }

  async refresh(rawRefreshToken: string): Promise<Tokens> {
    const tokenHash = this.hashToken(rawRefreshToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { include: { role: true, tenant: true } } },
    });
    if (
      !stored ||
      stored.revokedAt ||
      stored.expiresAt <= new Date() ||
      stored.user.status !== 'ACTIVE' ||
      stored.user.tenant.status !== 'ACTIVE'
    ) {
      throw new UnauthorizedException('Refresh token is invalid or expired');
    }

    const permissions = await this.prisma.permission.findMany({
      where: { roles: { some: { roleId: stored.user.roleId } } },
      select: { key: true },
    });

    const tokens = await this.issueTokens({
      sub: stored.userId,
      tenantId: stored.tenantId,
      role: stored.user.role.name,
      permissions: permissions.map((permission) => permission.key),
      accountType: stored.user.tenant.accountType,
    });

    await this.prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });
    return tokens;
  }

  async forgotPassword(email: string): Promise<void> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({ where: { email: normalizedEmail } });
    if (!user) return;

    const token = randomBytes(32).toString('hex');
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordResetTokenHash: this.hashToken(token),
        passwordResetExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });
  }

  async resetPassword(token: string, password: string): Promise<void> {
    const tokenHash = this.hashToken(token);
    const user = await this.prisma.user.findFirst({
      where: {
        passwordResetTokenHash: tokenHash,
        passwordResetExpiresAt: { gt: new Date() },
      },
    });
    if (!user) throw new UnauthorizedException('Reset token is invalid or expired');

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
      },
    });
  }

  private async issueTokens(principal: AuthenticatedPrincipal): Promise<Tokens> {
    const accessSecret = process.env.JWT_ACCESS_SECRET;
    const refreshSecret = process.env.JWT_REFRESH_SECRET;
    if (!accessSecret || !refreshSecret) {
      throw new Error('JWT secrets are not configured');
    }

    const accessToken = await this.jwt.signAsync(principal, {
      secret: accessSecret,
      expiresIn: (process.env.JWT_ACCESS_TTL ?? '15m') as never,
    });
    const refreshToken = randomBytes(48).toString('base64url');
    const refreshTokenHash = this.hashToken(refreshToken);

    await this.prisma.refreshToken.create({
      data: {
        tenantId: principal.tenantId,
        userId: principal.sub,
        tokenHash: refreshTokenHash,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    return {
      accessToken,
      refreshToken,
      expiresIn: process.env.JWT_ACCESS_TTL ?? '15m',
    };
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private async uniqueSlug(base: string): Promise<string> {
    let slug = base;
    for (let suffix = 1; ; suffix += 1) {
      const existing = await this.prisma.tenant.findUnique({ where: { slug } });
      if (!existing) return slug;
      slug = `${base}-${suffix}`;
    }
  }
}
