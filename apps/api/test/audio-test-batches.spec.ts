import { BadRequestException } from '@nestjs/common';
import { AudioTestBatchesService } from '../src/providers/audio-test-batches.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('AudioTestBatchesService', () => {
  const originalEnvironment = {
    PLIVO_AUTH_ID: process.env.PLIVO_AUTH_ID,
    PLIVO_AUTH_TOKEN: process.env.PLIVO_AUTH_TOKEN,
    PLIVO_CALLER_ID: process.env.PLIVO_CALLER_ID,
    API_PUBLIC_URL: process.env.API_PUBLIC_URL,
  };

  afterEach(() => {
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    jest.restoreAllMocks();
  });

  it('requires explicit consent before creating a batch', async () => {
    const prisma = {
      audioTestBatch: { create: jest.fn() },
    } as unknown as PrismaService;
    const service = new AudioTestBatchesService(prisma);

    await expect(service.createBatch('tenant-1', 'user-1', ['9876543210'], false))
      .rejects.toThrow(BadRequestException);
    expect(prisma.audioTestBatch.create).not.toHaveBeenCalled();
  });

  it('preserves numbers in order without adding a country prefix', async () => {
    const prisma = {
      audioTestBatch: {
        create: jest.fn().mockResolvedValue({ id: 'batch-1' }),
        findFirst: jest.fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'batch-1', calls: [] }),
      },
    } as unknown as PrismaService;
    const service = new AudioTestBatchesService(prisma);

    await service.createBatch(
      'tenant-1',
      'user-1',
      [' 9876543210 ', '+919876543211'],
      true,
    );

    expect(prisma.audioTestBatch.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        calls: {
          create: [
            expect.objectContaining({ phoneNumber: '9876543210', position: 0 }),
            expect.objectContaining({ phoneNumber: '+919876543211', position: 1 }),
          ],
        },
      }),
    }));
  });

  it('starts only the next queued number and sends it unchanged to Plivo', async () => {
    process.env.PLIVO_AUTH_ID = 'auth-id';
    process.env.PLIVO_AUTH_TOKEN = 'auth-token';
    process.env.PLIVO_CALLER_ID = '+911234567890';
    process.env.API_PUBLIC_URL = 'https://api.example.com';
    const prisma = {
      audioTestBatch: {
        findFirst: jest.fn()
          .mockResolvedValueOnce({ id: 'batch-1', status: 'QUEUED', startedAt: null, totalCalls: 2 })
          .mockResolvedValueOnce({ id: 'batch-1', status: 'RUNNING', calls: [] }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      audioTestCall: {
        findFirst: jest.fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'call-1', phoneNumber: '9876543210', position: 0 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({}),
      },
      audioTestCallEvent: { create: jest.fn().mockResolvedValue({}) },
    } as unknown as PrismaService;
    const fetch = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ request_uuid: 'request-1' }), { status: 201 }),
    );
    const service = new AudioTestBatchesService(prisma);

    await service.startNext('tenant-1', 'batch-1');

    const requestBody = fetch.mock.calls[0][1]?.body;
    expect(new URLSearchParams(String(requestBody)).get('to')).toBe('9876543210');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('does not place another call while one call in the batch is active', async () => {
    const prisma = {
      audioTestBatch: {
        findFirst: jest.fn()
          .mockResolvedValueOnce({ id: 'batch-1', status: 'RUNNING', startedAt: new Date(), totalCalls: 2 })
          .mockResolvedValueOnce({ id: 'batch-1', status: 'RUNNING', calls: [] }),
      },
      audioTestCall: {
        findFirst: jest.fn().mockResolvedValue({ id: 'call-1' }),
      },
    } as unknown as PrismaService;
    const fetch = jest.spyOn(global, 'fetch');
    const service = new AudioTestBatchesService(prisma);

    await service.startNext('tenant-1', 'batch-1');

    expect(fetch).not.toHaveBeenCalled();
    expect(prisma.audioTestCall.findFirst).toHaveBeenCalledTimes(1);
  });

  it('persists provider status and call-end details', async () => {
    const prisma = {
      audioTestCall: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'call-1',
          tenantId: 'tenant-1',
          batchId: 'batch-1',
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        count: jest.fn().mockResolvedValue(0),
      },
      audioTestCallEvent: { create: jest.fn().mockResolvedValue({}) },
      audioTestBatch: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;
    const service = new AudioTestBatchesService(prisma);

    await expect(service.recordProviderStatus('call-1', {
      CallUUID: 'provider-call-1',
      CallStatus: 'completed',
      Duration: '7',
      BillDuration: '30',
    })).resolves.toEqual({ received: true });

    expect(prisma.audioTestCall.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        status: 'COMPLETED',
        providerCallId: 'provider-call-1',
        durationSeconds: 7,
      }),
    }));
    expect(prisma.audioTestCallEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ eventType: 'COMPLETED' }),
    }));
    expect(prisma.audioTestBatch.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'COMPLETED' }),
    }));
  });

  it('automatically starts the next call for an API batch after a terminal provider status', async () => {
    const prisma = {
      audioTestCall: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'call-1',
          tenantId: 'tenant-1',
          batchId: 'batch-1',
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        count: jest.fn().mockResolvedValue(1),
      },
      audioTestCallEvent: { create: jest.fn().mockResolvedValue({}) },
      audioTestBatch: {
        findUnique: jest.fn().mockResolvedValue({ apiKeyId: 'key-1' }),
      },
    } as unknown as PrismaService;
    const service = new AudioTestBatchesService(prisma);
    const startNext = jest.spyOn(service, 'startNext').mockResolvedValue({} as never);

    await service.recordProviderStatus('call-1', {
      CallUUID: 'provider-call-1',
      CallStatus: 'completed',
    });

    expect(startNext).toHaveBeenCalledWith('tenant-1', 'batch-1');
  });
});
