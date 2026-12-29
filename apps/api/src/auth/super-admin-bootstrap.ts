import { ConflictException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';

const PLATFORM_TENANT_SLUG = 'platform-admin';

export async function bootstrapSuperAdmin(
  prisma: PrismaClient,
  config: { email: string; password: string; name: string },
): Promise<void> {
  const role = await prisma.role.findUnique({ where: { name: 'Super Admin' } });
  if (!role) throw new Error('Super Admin role is not initialized; run role seeding first');

  const tenant = await prisma.tenant.upsert({
    where: { slug: PLATFORM_TENANT_SLUG },
    update: {},
    create: {
      name: 'Platform Administration',
      slug: PLATFORM_TENANT_SLUG,
      businessType: 'Platform Administration',
      accountType: 'BUSINESS',
    },
  });
  const existingUser = await prisma.user.findFirst({
    where: { email: config.email },
    select: {
      id: true,
      tenantId: true,
      roleId: true,
      status: true,
      deletedAt: true,
      passwordHash: true,
      name: true,
    },
  });

  if (existingUser && existingUser.tenantId !== tenant.id) {
    throw new ConflictException('Configured Super Admin email is already in use by another account');
  }
  if (existingUser && (existingUser.deletedAt || existingUser.status !== 'ACTIVE')) {
    throw new ConflictException('Configured Super Admin account is inactive');
  }

  const passwordMatches = existingUser
    ? await argon2.verify(existingUser.passwordHash, config.password)
    : false;
  const roleChanged = existingUser !== null && existingUser.roleId !== role.id;
  const nameChanged = existingUser !== null && existingUser.name !== config.name;

  if (!existingUser) {
    await prisma.user.create({
      data: {
        tenantId: tenant.id,
        roleId: role.id,
        name: config.name,
        email: config.email,
        passwordHash: await argon2.hash(config.password, { type: argon2.argon2id }),
      },
    });
    return;
  }

  if (!passwordMatches || roleChanged || nameChanged) {
    await prisma.user.update({
      where: { id: existingUser.id },
      data: {
        name: config.name,
        roleId: role.id,
        ...(!passwordMatches && {
          passwordHash: await argon2.hash(config.password, { type: argon2.argon2id }),
        }),
      },
    });
    if (!passwordMatches || roleChanged) {
      await prisma.refreshToken.updateMany({
        where: { userId: existingUser.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  }
}
