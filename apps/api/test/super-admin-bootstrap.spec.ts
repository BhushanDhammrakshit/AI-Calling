import * as argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';
import { bootstrapSuperAdmin } from '../src/auth/super-admin-bootstrap';

describe('bootstrapSuperAdmin', () => {
  it('creates a platform admin with an Argon2 password hash', async () => {
    const userCreate = jest.fn().mockResolvedValue({});
    const prisma = {
      role: { findUnique: jest.fn().mockResolvedValue({ id: 'super-admin-role' }) },
      tenant: { upsert: jest.fn().mockResolvedValue({ id: 'platform-tenant' }) },
      user: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: userCreate,
      },
    } as unknown as PrismaClient;

    await bootstrapSuperAdmin(prisma, {
      email: 'admin@example.test',
      password: 'a-unique-long-password',
      name: 'Platform Admin',
    });

    const passwordHash = userCreate.mock.calls[0][0].data.passwordHash as string;
    expect(passwordHash).not.toBe('a-unique-long-password');
    await expect(argon2.verify(passwordHash, 'a-unique-long-password')).resolves.toBe(true);
    expect(userCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: 'platform-tenant',
        roleId: 'super-admin-role',
        email: 'admin@example.test',
      }),
    });
  });

  it('revokes existing sessions when the configured password changes', async () => {
    const userUpdate = jest.fn().mockResolvedValue({});
    const refreshTokenUpdate = jest.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      role: { findUnique: jest.fn().mockResolvedValue({ id: 'super-admin-role' }) },
      tenant: { upsert: jest.fn().mockResolvedValue({ id: 'platform-tenant' }) },
      user: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'admin-user',
          tenantId: 'platform-tenant',
          roleId: 'super-admin-role',
          status: 'ACTIVE',
          deletedAt: null,
          passwordHash: await argon2.hash('previous-long-password', { type: argon2.argon2id }),
        }),
        update: userUpdate,
      },
      refreshToken: { updateMany: refreshTokenUpdate },
    } as unknown as PrismaClient;

    await bootstrapSuperAdmin(prisma, {
      email: 'admin@example.test',
      password: 'a-different-long-password',
      name: 'Platform Admin',
    });

    expect(userUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'admin-user' },
      data: expect.objectContaining({ roleId: 'super-admin-role' }),
    }));
    expect(refreshTokenUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'admin-user', revokedAt: null },
    }));
  });
});
