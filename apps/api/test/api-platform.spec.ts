import { createHash } from 'crypto';
import { UnauthorizedException } from '@nestjs/common';
import { ApiPlatformService } from '../src/providers/api-platform.service';
import { AudioTestBatchesService } from '../src/providers/audio-test-batches.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('ApiPlatformService API keys', () => {
  it('returns a new key once and persists only its hash', async () => {
    const create = jest.fn().mockImplementation((input: {
      data: { tenantId: string; name: string; keyPrefix: string; keyHash: string };
      select: unknown;
    }) => Promise.resolve({
      id: 'key-1',
      name: input.data.name,
      keyPrefix: input.data.keyPrefix,
      createdAt: new Date('2026-12-28T00:00:00.000Z'),
    }));
    const prisma = { apiKey: { create } } as unknown as PrismaService;
    const service = new ApiPlatformService(prisma, {} as AudioTestBatchesService);

    const result = await service.createKey('tenant-1', '  Production  ');
    const stored = create.mock.calls[0][0].data;

    expect(result.key).toMatch(/^pl_live_[A-Za-z0-9_-]+$/);
    expect(result.name).toBe('Production');
    expect(stored.name).toBe('Production');
    expect(stored.keyHash).toBe(createHash('sha256').update(result.key).digest('hex'));
    expect(stored.keyHash).not.toBe(result.key);
  });

  it('rejects invalid keys and accepts only the matching hash', async () => {
    const secret = 'pl_live_test-secret';
    const keyHash = createHash('sha256').update(secret).digest('hex');
    const findUnique = jest.fn().mockResolvedValue({
      id: 'key-1',
      tenantId: 'tenant-1',
      keyHash,
      revokedAt: null,
    });
    const update = jest.fn().mockResolvedValue({});
    const prisma = { apiKey: { findUnique, update } } as unknown as PrismaService;
    const service = new ApiPlatformService(prisma, {} as AudioTestBatchesService);

    await expect(service.authenticateKey(secret)).resolves.toEqual({
      id: 'key-1',
      tenantId: 'tenant-1',
    });
    await expect(service.authenticateKey(`${secret}-wrong`)).rejects.toThrow(UnauthorizedException);
    expect(update).toHaveBeenCalledTimes(1);
  });
});
