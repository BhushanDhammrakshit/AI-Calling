import { createHash } from 'crypto';
import { UnauthorizedException } from '@nestjs/common';
import { ApiPlatformService } from '../src/providers/api-platform.service';
import { AudioTestBatchesService } from '../src/providers/audio-test-batches.service';
import { signAudioAssetId } from '../src/providers/audio-signature';
import { R2StorageService } from '../src/providers/r2-storage.service';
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
    const service = new ApiPlatformService(
      prisma,
      {} as AudioTestBatchesService,
      {} as R2StorageService,
    );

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
    const service = new ApiPlatformService(
      prisma,
      {} as AudioTestBatchesService,
      {} as R2StorageService,
    );

    await expect(service.authenticateKey(secret)).resolves.toEqual({
      id: 'key-1',
      tenantId: 'tenant-1',
    });
    await expect(service.authenticateKey(`${secret}-wrong`)).rejects.toThrow(UnauthorizedException);
    expect(update).toHaveBeenCalledTimes(1);
  });
});

describe('ApiPlatformService audio storage', () => {
  const wavBuffer = Buffer.alloc(12);
  wavBuffer.write('RIFF', 0);
  wavBuffer.write('WAVE', 8);

  it('stores new audio in R2 and persists the object key', async () => {
    const create = jest.fn().mockImplementation((input: {
      data: {
        id: string;
        fileName: string;
        mimeType: string;
        sizeBytes: number;
        storagePath: string;
      };
    }) => Promise.resolve({
      id: input.data.id,
      fileName: input.data.fileName,
      mimeType: input.data.mimeType,
      sizeBytes: input.data.sizeBytes,
      createdAt: new Date('2026-12-28T00:00:00.000Z'),
    }));
    const prisma = { apiAudioAsset: { create } } as unknown as PrismaService;
    const storage = {
      putObject: jest.fn().mockResolvedValue(undefined),
      deleteObject: jest.fn().mockResolvedValue(undefined),
    } as unknown as R2StorageService;
    const service = new ApiPlatformService(prisma, {} as AudioTestBatchesService, storage);

    await service.uploadAudio('tenant-1', {
      originalname: 'recording.wav',
      mimetype: 'audio/wav',
      size: wavBuffer.length,
      buffer: wavBuffer,
    });

    const { storagePath } = create.mock.calls[0][0].data;
    expect(storagePath).toMatch(/^r2:audio\/tenant-1\/[a-f0-9]{36}\.wav$/);
    expect(storage.putObject).toHaveBeenCalledWith(
      storagePath.slice('r2:'.length),
      wavBuffer,
      'audio/wav',
    );
  });

  it('removes the R2 object if metadata creation fails', async () => {
    const databaseError = new Error('Database unavailable');
    const create = jest.fn().mockRejectedValue(databaseError);
    const prisma = { apiAudioAsset: { create } } as unknown as PrismaService;
    const storage = {
      putObject: jest.fn().mockResolvedValue(undefined),
      deleteObject: jest.fn().mockResolvedValue(undefined),
    } as unknown as R2StorageService;
    const service = new ApiPlatformService(prisma, {} as AudioTestBatchesService, storage);

    await expect(service.uploadAudio('tenant-1', {
      originalname: 'recording.wav',
      mimetype: 'audio/wav',
      size: wavBuffer.length,
      buffer: wavBuffer,
    })).rejects.toBe(databaseError);
    expect(storage.deleteObject).toHaveBeenCalledWith(expect.stringMatching(/^audio\/tenant-1\/[a-f0-9]{36}\.wav$/));
  });

  it('retrieves R2-backed audio through its signed API URL', async () => {
    const previousSecret = process.env.JWT_ACCESS_SECRET;
    process.env.JWT_ACCESS_SECRET = 'test-secret-for-audio-signatures';
    try {
      const expiresAt = String(Date.now() + 60_000);
      const signature = signAudioAssetId('asset-1', expiresAt);
      const findUnique = jest.fn().mockResolvedValue({
        storagePath: 'r2:audio/tenant-1/recording.wav',
        mimeType: 'audio/wav',
      });
      const prisma = { apiAudioAsset: { findUnique } } as unknown as PrismaService;
      const storage = {
        getObject: jest.fn().mockResolvedValue(wavBuffer),
      } as unknown as R2StorageService;
      const service = new ApiPlatformService(prisma, {} as AudioTestBatchesService, storage);

      await expect(service.getPublicAudio('asset-1', expiresAt, signature)).resolves.toEqual({
        buffer: wavBuffer,
        mimeType: 'audio/wav',
      });
      expect(storage.getObject).toHaveBeenCalledWith('audio/tenant-1/recording.wav');
    } finally {
      if (previousSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
      else process.env.JWT_ACCESS_SECRET = previousSecret;
    }
  });
});
