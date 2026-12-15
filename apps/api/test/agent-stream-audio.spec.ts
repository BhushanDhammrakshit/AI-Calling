import {
  mulawToPcm,
  pcmToMulaw,
  PLIVO_AUDIO_CHUNK_BYTES,
} from '../../worker/src/agent-stream';

describe('Plivo audio conversion', () => {
  it('uses 20ms chunks at 8kHz', () => {
    expect(PLIVO_AUDIO_CHUNK_BYTES).toBe(160);
  });

  it('converts PCM to mu-law and back to signed 16-bit PCM', () => {
    const pcm = Buffer.alloc(4);
    pcm.writeInt16LE(0, 0);
    pcm.writeInt16LE(1000, 2);

    const mulaw = pcmToMulaw(pcm);
    const decoded = mulawToPcm(mulaw);

    expect(mulaw).toHaveLength(2);
    expect(decoded).toHaveLength(4);
    expect(decoded.readInt16LE(0)).toBe(0);
    expect(Math.abs(decoded.readInt16LE(2) - 1000)).toBeLessThan(300);
  });

  it('decodes mu-law silence to zero PCM', () => {
    const decoded = mulawToPcm(Buffer.from([0xff]));

    expect(decoded).toHaveLength(2);
    expect(decoded.readInt16LE(0)).toBe(0);
  });
});
