import { createHmac } from 'crypto';
import { UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { ProvidersController } from '../src/providers/providers.controller';
import { verifyPlivoWebhook } from '../src/providers/plivo-signature';
import { CallStatus } from '../src/prisma-enums';

function signV3(
  url: string,
  nonce: string,
  authToken: string,
  body: Record<string, unknown>,
): string {
  const parsed = new URL(url);
  const query = [...parsed.searchParams.entries()]
    .sort(([leftKey, leftValue], [rightKey, rightValue]) =>
      leftKey === rightKey
        ? leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0
        : leftKey < rightKey ? -1 : 1,
    )
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
  const baseUrl = `${parsed.origin}${parsed.pathname}${query ? `?${query}` : ''}`;
  const bodyString = Object.entries(body)
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([key, value]) => `${key}${value}`)
    .join('');
  return createHmac('sha256', authToken)
    .update(`${baseUrl}${query ? '.' : ''}${bodyString}.${nonce}`)
    .digest('base64');
}

function requestWithHeaders(
  path: string,
  headers: Record<string, string>,
): Request {
  return {
    originalUrl: path,
    url: path,
    headers,
  } as unknown as Request;
}

describe('Plivo webhook authentication', () => {
  const authToken = 'test-auth-token';

  beforeEach(() => {
    process.env.API_PUBLIC_URL = 'https://api.example.com';
  });

  it('accepts a valid V3 signature', () => {
    const path = '/api/providers/plivo/callback?callId=call-1';
    const nonce = 'nonce-1';
    const body = { CallUUID: 'provider-call-1', CallStatus: 'completed' };
    const signature = signV3(
      `https://api.example.com${path}`,
      nonce,
      authToken,
      body,
    );
    const request = requestWithHeaders(path, {
      'x-plivo-signature-v3': signature,
      'x-plivo-signature-v3-nonce': nonce,
    });

    expect(verifyPlivoWebhook(request, 'POST', body, authToken)).toBe(true);
  });

  it('accepts a valid V2 signature', () => {
    const path = '/api/providers/plivo/callback?callId=call-1';
    const nonce = 'nonce-2';
    const expected = createHmac('sha256', authToken)
      .update(`https://api.example.com/api/providers/plivo/callback${nonce}`)
      .digest('base64');
    const request = requestWithHeaders(path, {
      'x-plivo-signature-v2': expected,
      'x-plivo-signature-v2-nonce': nonce,
    });

    expect(verifyPlivoWebhook(request, 'POST', {}, authToken)).toBe(true);
  });

  it('rejects an invalid signature', () => {
    const request = requestWithHeaders('/api/providers/plivo/callback?callId=call-1', {
      'x-plivo-signature-v3': 'invalid',
      'x-plivo-signature-v3-nonce': 'nonce',
    });

    expect(verifyPlivoWebhook(request, 'POST', {}, authToken)).toBe(false);
  });
});

describe('ProvidersController', () => {
  beforeEach(() => {
    process.env.API_PUBLIC_URL = 'https://api.example.com';
    process.env.PLIVO_AUTH_TOKEN = 'test-auth-token';
    process.env.AGENTSTREAM_PUBLIC_URL = 'wss://agent.example.com/agent';
    process.env.AGENTSTREAM_SECRET = 'agent-stream-secret-with-at-least-32-characters';
  });

  it('streams the test recording from the API public directory', async () => {
    const controller = new ProvidersController({} as never, {} as never);
    const chunks: Buffer[] = [];

    for await (const chunk of controller.testAudio().getStream()) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }

    expect(Buffer.concat(chunks).length).toBeGreaterThan(0);
  });

  it('returns valid answer XML for a valid V3 signature', () => {
    const path = '/api/providers/plivo/answer?callId=call-1';
    const nonce = 'answer-nonce';
    const body = { CallUUID: 'provider-call-1' };
    const signature = signV3(
      `https://api.example.com${path}`,
      nonce,
      'test-auth-token',
      body,
    );
    const controller = new ProvidersController({} as never, {} as never);
    const request = requestWithHeaders(path, {
      'x-plivo-signature-v3': signature,
      'x-plivo-signature-v3-nonce': nonce,
    });

    const xml = controller.answer(request, 'call-1', body);

    expect(xml).toContain('<Stream bidirectional="true" keepCallAlive="true"');
    expect(xml).toContain('wss://agent.example.com/agent?callId=call-1&amp;signature=');
  });

  it('signs STT language metadata into the AgentStream URL', () => {
    const path = '/api/providers/plivo/answer?callId=call-1&sttLanguageCode=mr-IN';
    const nonce = 'answer-language-nonce';
    const body = { CallUUID: 'provider-call-1' };
    const signature = signV3(
      `https://api.example.com${path}`,
      nonce,
      'test-auth-token',
      body,
    );
    const controller = new ProvidersController({} as never, {} as never);
    const request = requestWithHeaders(path, {
      'x-plivo-signature-v3': signature,
      'x-plivo-signature-v3-nonce': nonce,
    });

    const xml = controller.answer(request, 'call-1', body, 'mr-IN');
    const sttSignature = createHmac('sha256', process.env.AGENTSTREAM_SECRET ?? '')
      .update('call-1')
      .update('\0')
      .update('mr-IN')
      .digest('hex');

    expect(xml).toContain(`sttLanguageCode=mr-IN&amp;sttSignature=${sttSignature}`);
  });

  it('rejects an invalid answer signature', () => {
    const controller = new ProvidersController({} as never, {} as never);
    const request = requestWithHeaders('/api/providers/plivo/answer?callId=call-1', {
      'x-plivo-signature-v3': 'invalid',
      'x-plivo-signature-v3-nonce': 'nonce',
    });

    expect(() => controller.answer(request, 'call-1', {}))
      .toThrow(UnauthorizedException);
  });

  it('does not run campaign completion for a duplicate terminal callback', async () => {
    const prisma = {
      call: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'call-1',
          tenantId: 'tenant-1',
          campaignId: 'campaign-1',
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        count: jest.fn(),
      },
      campaign: {
        updateMany: jest.fn(),
      },
    };
    const path = '/api/providers/plivo/callback?callId=call-1';
    const nonce = 'callback-nonce';
    const body = { CallUUID: 'provider-call-1', CallStatus: 'completed' };
    const signature = signV3(
      `https://api.example.com${path}`,
      nonce,
      'test-auth-token',
      body,
    );
    const controller = new ProvidersController(prisma as never, {} as never);
    const request = requestWithHeaders(path, {
      'x-plivo-signature-v3': signature,
      'x-plivo-signature-v3-nonce': nonce,
    });

    await expect(controller.callback(request, 'call-1', body)).resolves.toEqual({ received: true });
    expect(prisma.call.count).not.toHaveBeenCalled();
    expect(prisma.campaign.updateMany).not.toHaveBeenCalled();
  });

  it('prevents a delayed ringing callback from overwriting a terminal status', async () => {
    const prisma = {
      call: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'call-1',
          tenantId: 'tenant-1',
          campaignId: null,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const path = '/api/providers/plivo/callback?callId=call-1';
    const nonce = 'ringing-nonce';
    const body = { CallUUID: 'provider-call-1', CallStatus: 'ringing' };
    const signature = signV3(
      `https://api.example.com${path}`,
      nonce,
      'test-auth-token',
      body,
    );
    const controller = new ProvidersController(prisma as never, {} as never);
    const request = requestWithHeaders(path, {
      'x-plivo-signature-v3': signature,
      'x-plivo-signature-v3-nonce': nonce,
    });

    await controller.callback(request, 'call-1', body);

    expect(prisma.call.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        status: { in: [CallStatus.QUEUED, CallStatus.INITIATED] },
      }),
    }));
  });

  it('uses actual call duration instead of billed duration', async () => {
    const prisma = {
      call: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'call-1',
          tenantId: 'tenant-1',
          campaignId: null,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const path = '/api/providers/plivo/callback?callId=call-1';
    const nonce = 'duration-nonce';
    const body = {
      CallUUID: 'provider-call-1',
      CallStatus: 'completed',
      Duration: '7',
      BillDuration: '30',
    };
    const signature = signV3(
      `https://api.example.com${path}`,
      nonce,
      'test-auth-token',
      body,
    );
    const controller = new ProvidersController(prisma as never, {} as never);
    const request = requestWithHeaders(path, {
      'x-plivo-signature-v3': signature,
      'x-plivo-signature-v3-nonce': nonce,
    });

    await controller.callback(request, 'call-1', body);

    expect(prisma.call.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ durationSeconds: 7 }),
    }));
  });
});
