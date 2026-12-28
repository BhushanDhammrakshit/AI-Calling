import { createHmac, timingSafeEqual } from 'crypto';

export function signAudioAssetId(assetId: string, expiresAt: string): string {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret) throw new Error('JWT_ACCESS_SECRET is required to sign uploaded audio URLs');
  return createHmac('sha256', secret).update(assetId).update('\0').update(expiresAt).digest('hex');
}

export function verifyAudioAssetSignature(
  assetId: string,
  expiresAt: string,
  signature: string,
): boolean {
  const expiresAtMs = Number(expiresAt);
  if (!/^\d+$/.test(expiresAt) || !Number.isSafeInteger(expiresAtMs) || expiresAtMs <= Date.now()) {
    return false;
  }
  const expected = signAudioAssetId(assetId, expiresAt);
  return Buffer.byteLength(expected) === Buffer.byteLength(signature)
    && timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}
