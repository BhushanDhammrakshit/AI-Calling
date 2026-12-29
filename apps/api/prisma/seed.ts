import { PrismaClient } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import { existsSync } from 'fs';
import { resolve } from 'path';
import { bootstrapSuperAdmin } from '../src/auth/super-admin-bootstrap';

const envPath = [
  resolve(process.cwd(), '.env'),
  resolve(process.cwd(), '..', '..', '.env'),
].find(existsSync);

if (envPath) loadEnv({ path: envPath });

const prisma = new PrismaClient();

const rolesAndPermissions: Record<string, string[]> = {
  'Super Admin': ['admin:*', 'tenants:*', 'users:*', 'audit:*'],
  'Business Owner': ['customers:*', 'agents:*', 'campaigns:*', 'calls:*', 'billing:*', 'team:*'],
  'Business Manager': ['customers:*', 'agents:read', 'agents:update', 'campaigns:*', 'calls:*', 'reports:*', 'team:read'],
  'Business Agent': ['customers:read', 'customers:update', 'calls:read', 'calls:update', 'followups:*'],
};

async function main(): Promise<void> {
  for (const [roleName, keys] of Object.entries(rolesAndPermissions)) {
    const role = await prisma.role.upsert({
      where: { name: roleName },
      update: {},
      create: { name: roleName },
    });
    for (const key of keys) {
      const permission = await prisma.permission.upsert({
        where: { key },
        update: {},
        create: { key },
      });
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        update: {},
        create: { roleId: role.id, permissionId: permission.id },
      });
    }
  }

  const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SUPER_ADMIN_PASSWORD;
  if (!email && !password) return;
  if (!email || !password) {
    throw new Error('SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD must both be configured');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('SUPER_ADMIN_EMAIL must be a valid email address');
  }
  if (password.length < 16) {
    throw new Error('SUPER_ADMIN_PASSWORD must be at least 16 characters');
  }

  await bootstrapSuperAdmin(prisma, {
    email,
    password,
    name: process.env.SUPER_ADMIN_NAME?.trim() || 'Platform Administrator',
  });
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error: unknown) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
