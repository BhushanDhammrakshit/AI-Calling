import { EventEmitter } from 'node:events';
import {
  buildModelMessages,
  mulawToPcm,
  pcmToMulaw,
  PLIVO_AUDIO_CHUNK_BYTES,
  Pcm16AudioBatcher,
  pcm16ToWav,
  prepareSpeech,
  resamplePcm16,
  SARVAM_STT_BATCH_BYTES,
  SarvamTtsSession,
} from '../../worker/src/agent-stream';
import { WebSocket } from 'ws';

class FakeSarvamTtsSocket extends EventEmitter {
  readyState: number = WebSocket.OPEN;
  readonly messages: string[] = [];

  constructor(private readonly failOnFirstFlush = false) {
    super();
    queueMicrotask(() => this.emit('open'));
  }

  send(message: string, callback?: (error?: Error) => void): void {
    this.messages.push(message);
    callback?.();
    if (JSON.parse(message).type === 'flush' && this.failOnFirstFlush) {
      queueMicrotask(() => this.emit('error', new Error('simulated socket failure')));
    } else if (JSON.parse(message).type === 'flush') {
      queueMicrotask(() => {
        this.emit('message', JSON.stringify({
          type: 'audio',
          data: { audio: Buffer.from([0xff, 0x7f]).toString('base64') },
        }));
        this.emit('message', JSON.stringify({ type: 'event', data: { event_type: 'final' } }));
      });
    }
  }

  ping(_data?: unknown, _mask?: boolean, callback?: (error?: Error) => void): void {
    callback?.();
  }

  close(): void {
    this.readyState = WebSocket.CLOSED;
  }

  terminate(): void {
    this.readyState = WebSocket.CLOSED;
  }
}

describe('Plivo audio conversion', () => {
  it('uses 200ms chunks at 8kHz', () => {
    expect(PLIVO_AUDIO_CHUNK_BYTES).toBe(1600);
  });

  it('preserves mu-law audio produced by the greeting TTS', async () => {
    const expectedAudio = Buffer.from([0xff, 0x7f, 0x00]);
    const createSpeech = jest.fn(async (
      _text: string,
      _language: string,
      onAudio: (audio: Buffer, final: boolean) => Promise<void>,
    ) => {
      await onAudio(expectedAudio, true);
    });

    await expect(prepareSpeech('Hello', 'English', createSpeech)).resolves.toEqual(expectedAudio);
    expect(createSpeech).toHaveBeenCalledWith('Hello', 'English', expect.any(Function));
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

describe('Sarvam inbound audio batching', () => {
  it('batches Plivo frames into 100ms PCM16 messages and flushes the remainder', () => {
    const batcher = new Pcm16AudioBatcher();
    const frame = Buffer.alloc(640, 1);

    expect(SARVAM_STT_BATCH_BYTES).toBe(3200);
    expect(batcher.add(frame)).toEqual([]);
    expect(batcher.add(frame)).toEqual([]);
    expect(batcher.add(frame)).toEqual([]);
    expect(batcher.add(frame)).toEqual([]);
    const fullBatch = batcher.add(frame);
    expect(fullBatch).toHaveLength(1);
    expect(fullBatch[0]).toHaveLength(SARVAM_STT_BATCH_BYTES);

    expect(batcher.add(frame)).toEqual([]);
    expect(batcher.flush()).toHaveLength(640);
    expect(batcher.flush()).toBeUndefined();
  });
});

describe('Sarvam streaming TTS session', () => {
  const previousEnvironment = {
    apiKey: process.env.SARVAM_API_KEY,
    model: process.env.SARVAM_TTS_MODEL,
    speaker: process.env.SARVAM_TTS_SPEAKER,
  };

  beforeEach(() => {
    process.env.SARVAM_API_KEY = 'test-subscription-key';
    process.env.SARVAM_TTS_MODEL = 'bulbul:v4-flash';
    process.env.SARVAM_TTS_SPEAKER = 'shubh_enhi_ads';
  });

  afterEach(() => {
    if (previousEnvironment.apiKey === undefined) delete process.env.SARVAM_API_KEY;
    else process.env.SARVAM_API_KEY = previousEnvironment.apiKey;
    if (previousEnvironment.model === undefined) delete process.env.SARVAM_TTS_MODEL;
    else process.env.SARVAM_TTS_MODEL = previousEnvironment.model;
    if (previousEnvironment.speaker === undefined) delete process.env.SARVAM_TTS_SPEAKER;
    else process.env.SARVAM_TTS_SPEAKER = previousEnvironment.speaker;
  });

  it('reuses one socket and keeps compatible telephony TTS settings', async () => {
    const sockets: FakeSarvamTtsSocket[] = [];
    const session = new SarvamTtsSession('English', () => {
      const socket = new FakeSarvamTtsSocket();
      sockets.push(socket);
      return socket;
    });
    const received: Buffer[] = [];
    try {
      await session.start();
      await session.speak('first reply', async (audio) => { if (audio.length) received.push(audio); });
      await session.speak('second reply', async (audio) => { if (audio.length) received.push(audio); });

      expect(sockets).toHaveLength(1);
      const messages = sockets[0].messages.map((message) => JSON.parse(message));
      expect(messages.filter((message) => message.type === 'config')).toHaveLength(1);
      expect(messages[0]).toEqual(expect.objectContaining({
        type: 'config',
        data: expect.objectContaining({
          speaker: 'shubh_enhi_ads',
          speech_sample_rate: 8000,
          output_audio_codec: 'mulaw',
        }),
      }));
      expect(messages.filter((message) => message.type === 'text')).toHaveLength(2);
      expect(received).toEqual([Buffer.from([0xff, 0x7f]), Buffer.from([0xff, 0x7f])]);
    } finally {
      session.close();
    }
  });

  it('reconnects once after a socket failure before any audio is emitted', async () => {
    const sockets: FakeSarvamTtsSocket[] = [];
    const session = new SarvamTtsSession('English', () => {
      const socket = new FakeSarvamTtsSocket(sockets.length === 0);
      sockets.push(socket);
      return socket;
    });
    try {
      await session.start();
      await session.speak('retry reply', async () => {});

      expect(sockets).toHaveLength(2);
      expect(sockets[1].messages.map((message) => JSON.parse(message).type)).toEqual([
        'config',
        'text',
        'flush',
      ]);
    } finally {
      session.close();
    }
  });

  it('rejects a speaker incompatible with the selected TTS model', () => {
    process.env.SARVAM_TTS_SPEAKER = 'shubh';
    expect(() => new SarvamTtsSession('English', () => new FakeSarvamTtsSocket()))
      .toThrow('SARVAM_TTS_SPEAKER is incompatible with SARVAM_TTS_MODEL');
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
