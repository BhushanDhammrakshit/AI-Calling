import { createHmac, timingSafeEqual } from 'crypto';
import { Request } from 'express';

type HeaderValue = string | string[] | undefined;

function header(request: Request, name: string): string | undefined {
  const value = request.headers[name] as HeaderValue;
  return Array.isArray(value) ? value[0] : value;
}

function normalizeParamValue(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

function sortedParamEntries(params: Record<string, unknown>): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        const normalized = normalizeParamValue(item);
        if (normalized !== undefined) entries.push([key, normalized]);
      }
    } else {
      const normalized = normalizeParamValue(value);
      if (normalized !== undefined) entries.push([key, normalized]);
    }
  }
  return entries.sort(([leftKey, leftValue], [rightKey, rightValue]) => {
    if (leftKey < rightKey) return -1;
    if (leftKey > rightKey) return 1;
    if (leftValue < rightValue) return -1;
    if (leftValue > rightValue) return 1;
    return 0;
  });
}

function getV3BaseString(
  url: URL,
  method: 'GET' | 'POST',
  params: Record<string, unknown>,
): string {
  const queryEntries = sortedParamEntries(getQueryParams(url));
  const query = queryEntries
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
  const baseUrl = `${url.origin}${url.pathname}${query ? `?${query}` : ''}`;

  if (method === 'GET') return baseUrl;

  const bodyEntries = sortedParamEntries(params);
  const body = bodyEntries.map(([key, value]) => `${key}${value}`).join('');
  if (!body) return baseUrl;
  return `${baseUrl}${query ? '.' : ''}${body}`;
}

function getQueryParams(url: URL): Record<string, unknown> {
  const params: Record<string, string[]> = {};
  for (const [key, value] of url.searchParams.entries()) {
    (params[key] ??= []).push(value);
  }
  return params;
}

function safeEqualBase64(received: string, expected: string): boolean {
  try {
    const receivedBuffer = Buffer.from(received, 'base64');
    const expectedBuffer = Buffer.from(expected, 'base64');
    return receivedBuffer.length === expectedBuffer.length
      && timingSafeEqual(receivedBuffer, expectedBuffer);
  } catch {
    return false;
  }
}

function verifyV3(
  url: URL,
  method: 'GET' | 'POST',
  params: Record<string, unknown>,
  nonce: string,
  authToken: string,
  signature: string,
): boolean {
  const expected = createHmac('sha256', authToken)
    .update(`${getV3BaseString(url, method, params)}.${nonce}`)
    .digest('base64');
  return signature.split(',').some((candidate) => safeEqualBase64(candidate.trim(), expected));
}

function verifyV2(url: URL, nonce: string, authToken: string, signature: string): boolean {
  const expected = createHmac('sha256', authToken)
    .update(`${url.origin}${url.pathname}${nonce}`)
    .digest('base64');
  return safeEqualBase64(signature, expected);
}

export function verifyPlivoWebhook(
  request: Request,
  method: 'GET' | 'POST',
  params: Record<string, unknown>,
  authToken: string,
): boolean {
  const publicUrl = process.env.API_PUBLIC_URL;
  if (!publicUrl) return false;

  let url: URL;
  try {
    url = new URL(request.originalUrl || request.url, publicUrl);
  } catch {
    return false;
  }

  const v3Signature = header(request, 'x-plivo-signature-v3');
  const v3Nonce = header(request, 'x-plivo-signature-v3-nonce');
  if (v3Signature && v3Nonce && verifyV3(url, method, params, v3Nonce, authToken, v3Signature)) {
    return true;
  }

  const maV3Signature = header(request, 'x-plivo-signature-ma-v3');
  if (maV3Signature && v3Nonce && verifyV3(url, method, params, v3Nonce, authToken, maV3Signature)) {
    return true;
  }

  const v2Signature = header(request, 'x-plivo-signature-v2');
  const v2Nonce = header(request, 'x-plivo-signature-v2-nonce');
  return Boolean(
    v2Signature
    && v2Nonce
    && verifyV2(url, v2Nonce, authToken, v2Signature),
  );
}

