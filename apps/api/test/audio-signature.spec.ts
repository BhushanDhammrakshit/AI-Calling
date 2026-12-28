import { signAudioAssetId, verifyAudioAssetSignature } from '../src/providers/audio-signature';

describe('uploaded audio signatures', () => {
  const originalSecret = process.env.JWT_ACCESS_SECRET;

  beforeAll(() => {
    process.env.JWT_ACCESS_SECRET = 'test-secret-with-more-than-thirty-two-characters';
  });

  afterAll(() => {
    if (originalSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = originalSecret;
  });

  it('accepts a valid signature only for its asset and unexpired timestamp', () => {
    const expiresAt = String(Date.now() + 60_000);
    const signature = signAudioAssetId('asset-1', expiresAt);

    expect(verifyAudioAssetSignature('asset-1', expiresAt, signature)).toBe(true);
    expect(verifyAudioAssetSignature('asset-2', expiresAt, signature)).toBe(false);
    expect(verifyAudioAssetSignature('asset-1', String(Date.now() - 1), signature)).toBe(false);
  });
});
