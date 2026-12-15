import {
  buildModelMessages,
  mulawToPcm,
  pcmToMulaw,
  PLIVO_AUDIO_CHUNK_BYTES,
  prepareTtsPcm16,
  pcm16ToWav,
  resamplePcm16,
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

  it('resamples 8 kHz PCM16 to 16 kHz', () => {
    const pcm8k = Buffer.alloc(4);
    pcm8k.writeInt16LE(0, 0);
    pcm8k.writeInt16LE(1000, 2);

    const pcm16k = resamplePcm16(pcm8k, 8000, 16000);

    expect(pcm16k).toHaveLength(8);
    expect(pcm16k.readInt16LE(0)).toBe(0);
    expect(pcm16k.readInt16LE(2)).toBe(500);
    expect(pcm16k.readInt16LE(4)).toBe(1000);
    expect(pcm16k.readInt16LE(6)).toBe(1000);
  });

  it('strips a WAV header and resamples 24 kHz PCM16 to 8 kHz', () => {
    const pcm24k = Buffer.alloc(24 * 2);
    for (let index = 0; index < 24; index += 1) {
      pcm24k.writeInt16LE(index, index * 2);
    }
    const wav = Buffer.alloc(44 + pcm24k.length);
    wav.write('RIFF', 0, 'ascii');
    wav.writeUInt32LE(36 + pcm24k.length, 4);
    wav.write('WAVE', 8, 'ascii');
    wav.write('fmt ', 12, 'ascii');
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(24000, 24);
    wav.writeUInt32LE(48000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36, 'ascii');
    wav.writeUInt32LE(pcm24k.length, 40);
    pcm24k.copy(wav, 44);

    const pcm8k = prepareTtsPcm16(wav, 24000);

    expect(pcm8k).toHaveLength(16);
    expect(pcm8k.readInt16LE(0)).toBe(0);
    expect(pcm8k.readInt16LE(2)).toBe(3);
    expect(pcm8k.readInt16LE(12)).toBe(18);
    expect(pcm8k.readInt16LE(14)).toBe(21);
  });

  it('wraps 16 kHz PCM16 in a WAV header', () => {
    const pcm = Buffer.alloc(4);
    pcm.writeInt16LE(100, 0);
    pcm.writeInt16LE(-100, 2);

    const wav = pcm16ToWav(pcm, 16000);

    expect(wav).toHaveLength(48);
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.readUInt32LE(24)).toBe(16000);
    expect(wav.readUInt32LE(40)).toBe(4);
    expect(wav.readInt16LE(44)).toBe(100);
    expect(wav.readInt16LE(46)).toBe(-100);
  });
});

describe('live call model messages', () => {
  it('sends prior conversation as real chat turns and the latest customer text separately', () => {
    expect(buildModelMessages(
      'system prompt',
      [
        { role: 'assistant', content: 'तुमचे 2000 रुपये बाकी आहेत.' },
        { role: 'user', content: 'थोडा प्रॉब्लेम आहे.' },
        { role: 'assistant', content: 'तुमचे 2000 रुपये बाकी आहेत.' },
        { role: 'user', content: '15 जानेवारी.' },
      ],
      '15 जानेवारी.',
    )).toEqual([
      { role: 'system', content: 'system prompt' },
      { role: 'assistant', content: 'तुमचे 2000 रुपये बाकी आहेत.' },
      { role: 'user', content: 'थोडा प्रॉब्लेम आहे.' },
      { role: 'assistant', content: 'तुमचे 2000 रुपये बाकी आहेत.' },
      { role: 'user', content: '15 जानेवारी.' },
    ]);
  });
});
