import {
  AUDIO_LEVEL_WINDOW_MS,
  BACKGROUND_MAX_RELATIVE_DB,
  BACKGROUND_MIN_SNR_DB,
  CallLevelTracker,
  classifyLevel,
  frameDb,
  LEVEL_MIN_FRAMES,
} from '../../worker/src/audio-level';

function sineFrame(amplitude: number, frequency = 440, sampleRate = 8000): Buffer {
  const samples = sampleRate / 50;
  const pcm = Buffer.alloc(samples * 2);
  for (let index = 0; index < samples; index += 1) {
    pcm.writeInt16LE(
      Math.round(amplitude * Math.sin((2 * Math.PI * frequency * index) / sampleRate)),
      index * 2,
    );
  }
  return pcm;
}

describe('audio level measurements', () => {
  it('calculates dBFS for silence, full-scale and quiet sine frames', () => {
    expect(frameDb(Buffer.alloc(320))).toBeCloseTo(20 * Math.log10(1 / 32768), 5);
    expect(frameDb(sineFrame(32767))).toBeCloseTo(-3.01, 1);
    expect(frameDb(sineFrame(1000))).toBeCloseTo(-33.3, 0);
  });

  it('adapts the noise floor slowly and ignores speech-level frames and AI echo', () => {
    const tracker = new CallLevelTracker();
    for (let index = 0; index < 50; index += 1) {
      tracker.pushFrame(index * 20, -50, false);
    }
    expect(tracker.noiseFloorDb).toBeGreaterThan(-60);
    expect(tracker.noiseFloorDb).toBeLessThan(-50);

    const floorBeforeSpeech = tracker.noiseFloorDb;
    tracker.pushFrame(1000, -20, false);
    tracker.pushFrame(1020, -25, false, false);
    expect(tracker.noiseFloorDb).toBe(floorBeforeSpeech);
  });

  it('retains a three-second ring window and measures the loudest 75 percent', () => {
    const tracker = new CallLevelTracker();
    [-50, -30, -30, -30, -10, -10, -10, -10].forEach((db, index) => {
      tracker.pushFrame(index * 20, db, true);
    });
    const measure = tracker.utteranceLevel(0, 140);
    expect(measure.frames).toBe(8);
    expect(measure.levelDb).toBe(-10);

    tracker.pushFrame(AUDIO_LEVEL_WINDOW_MS + 200, -40, false);
    expect(tracker.utteranceLevel(0, 140).frames).toBe(0);
  });

  it('requires two accepted utterances before calculating a reference', () => {
    const tracker = new CallLevelTracker();
    tracker.recordCustomerUtterance(-20);
    expect(tracker.customerReferenceDb).toBeNull();
    tracker.recordCustomerUtterance(-30);
    expect(tracker.customerReferenceDb).toBe(-25);
    expect(tracker.relativeDb(-37)).toBe(-12);

    [-10, -15, -20, -25, -30].forEach((level) => tracker.recordCustomerUtterance(level));
    expect(tracker.customerReferenceDb).toBe(-20);
  });

  it('classifies missing measurements as unknown and applies strict background thresholds', () => {
    expect(classifyLevel(null)).toBe('unknown');
    expect(classifyLevel({
      levelDb: -20,
      snrDb: 20,
      relativeDb: null,
    })).toBe('unknown');
    expect(classifyLevel({
      levelDb: -20,
      snrDb: BACKGROUND_MIN_SNR_DB,
      relativeDb: BACKGROUND_MAX_RELATIVE_DB,
    })).toBe('normal');
    expect(classifyLevel({
      levelDb: -20,
      snrDb: BACKGROUND_MIN_SNR_DB - 0.1,
      relativeDb: 0,
    })).toBe('likely_background');
    expect(classifyLevel({
      levelDb: -20,
      snrDb: BACKGROUND_MIN_SNR_DB,
      relativeDb: BACKGROUND_MAX_RELATIVE_DB - 0.1,
    })).toBe('likely_background');
    expect(LEVEL_MIN_FRAMES).toBeGreaterThanOrEqual(1);
  });

  it('includes 300 ms of pre-roll when computing the utterance level', () => {
    const tracker = new CallLevelTracker();
    const loudFrameDb = frameDb(sineFrame(5000));
    const quietFrameDb = frameDb(sineFrame(500));
    for (let index = 0; index < 40; index += 1) {
      tracker.pushFrame(index * 20, index >= 10 && index < 25 ? loudFrameDb : quietFrameDb, true);
    }

    const withPreRoll = tracker.utteranceLevel(500, 780);
    expect(withPreRoll.frames).toBe(30);
    expect(withPreRoll.levelDb).toBe(loudFrameDb);
  });

  it('simulates loud customer speech followed by much quieter speech', () => {
    const tracker = new CallLevelTracker();
    const loudFrame = sineFrame(5000);
    const quietFrame = sineFrame(500);
    const pushUtterance = (startMs: number, count: number, frame: Buffer) => {
      for (let index = 0; index < count; index += 1) {
        tracker.pushFrame(startMs + index * 20, frameDb(frame), true);
      }
      const endMs = startMs + (count - 1) * 20;
      return tracker.utteranceLevel(startMs, endMs);
    };

    const firstLoud = pushUtterance(0, 10, loudFrame);
    if (firstLoud.levelDb === null) throw new Error('Expected loud frames to produce a level');
    tracker.recordCustomerUtterance(firstLoud.levelDb);
    const secondLoud = pushUtterance(1000, 10, loudFrame);
    if (secondLoud.levelDb === null) throw new Error('Expected loud frames to produce a level');
    tracker.recordCustomerUtterance(secondLoud.levelDb);

    for (let index = 0; index < 15; index += 1) {
      tracker.pushFrame(1700 + index * 20, frameDb(quietFrame), true);
    }
    const quiet = pushUtterance(2000, 10, quietFrame);
    const relativeDb = quiet.levelDb === null ? null : tracker.relativeDb(quiet.levelDb);

    expect(quiet.frames).toBe(25);
    expect(relativeDb).toBeLessThan(-12);
    expect(classifyLevel({ ...quiet, relativeDb })).toBe('likely_background');
  });
});
