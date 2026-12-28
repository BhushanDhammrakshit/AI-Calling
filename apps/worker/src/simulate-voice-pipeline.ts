import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  BARGE_IN_THRESHOLD_MS,
  BargeInDetector,
  GREETING_RESPONSE_PAUSE_MS,
  InitialGreetingTranscriptGate,
  invalidateSpeechGeneration,
  isGreetingOnlyTranscript,
} from './voice-dialogue';

interface PlivoMessage {
  event: string;
  streamId?: string;
  name?: string;
  start?: { streamId?: string };
  media?: { payload?: string };
}

class FakePlivoWebSocket extends EventEmitter {
  readonly sent: PlivoMessage[] = [];
  readonly streamId = 'simulated-stream';

  start(): void {
    this.emit('message', JSON.stringify({
      event: 'start',
      start: { streamId: this.streamId },
    }));
  }

  send(raw: string): void {
    const message = JSON.parse(raw) as PlivoMessage;
    this.sent.push(message);
    if (message.event === 'checkpoint') {
      setTimeout(() => this.emit('playedStream', message.name), 250);
    }
  }
}

class MockSarvamSocket extends EventEmitter {
  open(): void {
    this.emit('open');
  }

  transcript(text: string): void {
    this.emit('transcript.final', text);
  }

  startSpeech(): void {
    this.emit('vad.speech_start');
  }

  endSpeech(): void {
    this.emit('vad.speech_end');
  }
}

const delay = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function simulateGreeting(customerSaysHello: boolean): Promise<{
  plivo: FakePlivoWebSocket;
  answers: string[];
}> {
  const plivo = new FakePlivoWebSocket();
  const sarvam = new MockSarvamSocket();
  const gate = new InitialGreetingTranscriptGate<string>();
  const answers: string[] = [];
  let hasStarted = false;
  let sttReady = false;
  let resolveCustomerReply = () => {};
  const customerReply = new Promise<void>((resolve) => { resolveCustomerReply = resolve; });

  const receiveTranscript = (text: string) => {
    if (gate.shouldQueueTranscript) {
      if (isGreetingOnlyTranscript(text)) return;
      if (gate.enqueue(text)) resolveCustomerReply();
      return;
    }
    answers.push(text);
  };
  sarvam.on('transcript.final', receiveTranscript);

  const startGreeting = () => {
    if (!hasStarted || !sttReady || !gate.start()) return;
    void (async () => {
      plivo.send(JSON.stringify({
        event: 'playAudio',
        streamId: plivo.streamId,
        media: { payload: Buffer.from('identity').toString('base64') },
      }));
      const identityCheckpoint = new Promise<void>((resolve) => {
        plivo.once('playedStream', () => resolve());
      });
      plivo.send(JSON.stringify({
        event: 'checkpoint',
        streamId: plivo.streamId,
        name: 'identity',
      }));
      await identityCheckpoint;
      if (!gate.hasPendingTranscript) {
        await Promise.race([customerReply, delay(GREETING_RESPONSE_PAUSE_MS)]);
      }
      if (!gate.hasPendingTranscript) {
        plivo.send(JSON.stringify({
          event: 'playAudio',
          streamId: plivo.streamId,
          media: { payload: Buffer.from('follow-up').toString('base64') },
        }));
      }
      const answer = gate.complete();
      if (answer) answers.push(answer);
    })();
  };

  plivo.on('message', (raw: string) => {
    const message = JSON.parse(raw) as PlivoMessage;
    if (message.event === 'start') {
      hasStarted = Boolean(message.start?.streamId);
      startGreeting();
    }
  });
  sarvam.on('open', () => {
    sttReady = true;
    startGreeting();
  });
  plivo.start();
  sarvam.open();

  if (customerSaysHello) {
    await delay(50);
    sarvam.transcript('hello');
    sarvam.endSpeech();
  }
  return { plivo, answers };
}

async function simulateBargeIn(): Promise<void> {
  const plivo = new FakePlivoWebSocket();
  const sarvam = new MockSarvamSocket();
  const handledTranscripts: string[] = [];
  let aiSpeaking = true;
  let turnLocked = true;
  let generation = 7;
  const detector = new BargeInDetector(() => {
    const nextGeneration = invalidateSpeechGeneration(aiSpeaking, generation, () => {
      plivo.send(JSON.stringify({ event: 'clearAudio', streamId: plivo.streamId }));
    });
    if (nextGeneration === generation) return;
    generation = nextGeneration;
    aiSpeaking = false;
    turnLocked = false;
  });
  plivo.send(JSON.stringify({
    event: 'playAudio',
    streamId: plivo.streamId,
    media: { payload: Buffer.from('active reply').toString('base64') },
  }));
  sarvam.on('vad.speech_start', () => detector.speechStarted(aiSpeaking));
  sarvam.on('vad.speech_end', () => detector.speechEnded());
  sarvam.on('transcript.final', (text: string) => {
    if (!aiSpeaking && !turnLocked) handledTranscripts.push(text);
  });

  sarvam.startSpeech();
  await delay(BARGE_IN_THRESHOLD_MS + 50);
  assert.equal(generation, 8);
  assert.equal(plivo.sent.some((message) => message.event === 'clearAudio'), true);
  sarvam.transcript('I can pay Friday');
  assert.deepEqual(handledTranscripts, ['I can pay Friday']);
  detector.clear();
}

async function main(): Promise<void> {
  const silentGreeting = await simulateGreeting(false);
  await delay(6000);
  const silentEvents = silentGreeting.plivo.sent.map((message) => message.event);
  assert.equal(silentEvents.includes('playAudio'), true, 'identity must play on stream start');
  assert.equal(silentEvents.filter((event) => event === 'playAudio').length, 2, 'follow-up must play during initial silence');
  assert.deepEqual(silentGreeting.answers, []);

  const helloGreeting = await simulateGreeting(true);
  await delay(GREETING_RESPONSE_PAUSE_MS + 500);
  assert.equal(helloGreeting.plivo.sent.filter((message) => message.event === 'playAudio').length, 2);
  assert.deepEqual(helloGreeting.answers, [], 'a greeting-only transcript must not replay as an answer');

  await simulateBargeIn();
  console.log('Voice pipeline simulation passed: silent start, greeting-word suppression, and barge-in.');
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
