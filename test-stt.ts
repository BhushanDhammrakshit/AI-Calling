import 'dotenv/config';
import { SarvamAIClient } from 'sarvamai';

function createSilentWav(
  sampleRate: number,
  durationSeconds: number,
): Buffer {
  const channels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const dataSize = Math.round(sampleRate * durationSeconds) * channels * bytesPerSample;
  const wav = Buffer.alloc(44 + dataSize);

  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + dataSize, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(channels, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * channels * bytesPerSample, 28);
  wav.writeUInt16LE(channels * bytesPerSample, 32);
  wav.writeUInt16LE(bitsPerSample, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(dataSize, 40);

  return wav;
}

async function main() {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) {
    throw new Error('SARVAM_API_KEY is not configured');
  }

  console.log('key length:', apiKey.length);

  const client = new SarvamAIClient({ apiSubscriptionKey: apiKey });
  const socket = await client.speechToTextStreaming.connect({
    'language-code': 'hi-IN',
    model: 'saaras:v4',
    input_audio_codec: 'wav',
    sample_rate: '16000',
    'Api-Subscription-Key': apiKey,
    reconnectAttempts: 0,
  });

  socket.on('message', (message: unknown) => console.log('msg', message));
  socket.on('error', (error: unknown) => console.log('error', error));
  socket.on('close', (event: unknown) => console.log('close', event));

  await socket.waitForOpen();
  console.log('OPEN ok');

  const sampleRate = 16000;
  const wav = createSilentWav(sampleRate, 0.5);
  socket.transcribe({
    audio: wav.toString('base64'),
    sample_rate: sampleRate,
    encoding: 'audio/wav',
  });
  console.log('sent 16kHz WAV audio');

  setTimeout(() => {
    socket.close();
  }, 5_000).unref();
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
