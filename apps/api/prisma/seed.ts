import { PrismaClient } from '@prisma/client';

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
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error: unknown) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
