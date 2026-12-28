export const AUDIO_LEVEL_WINDOW_MS = 3000;
export const AUDIO_LEVEL_FRAME_MS = 20;
export const LEVEL_MIN_FRAMES = Math.max(1, Math.floor(readNumberEnv('LEVEL_MIN_FRAMES', 5)));
export const BACKGROUND_MIN_SNR_DB = readNumberEnv('BACKGROUND_MIN_SNR_DB', 10);
export const BACKGROUND_MAX_RELATIVE_DB = readNumberEnv('BACKGROUND_MAX_RELATIVE_DB', -12);

export type AudioLevelClass = 'normal' | 'likely_background' | 'unknown';

export interface UtteranceLevelMeasurement {
  levelDb: number | null;
  snrDb: number | null;
  relativeDb: number | null;
}

interface AudioFrame {
  timestampMs: number;
  db: number;
}

function readNumberEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return process.env[name] !== undefined && Number.isFinite(value) ? value : fallback;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

export function frameDb(pcm: Buffer): number {
  let sumSquares = 0;
  let samples = 0;
  for (let offset = 0; offset + 1 < pcm.length; offset += 2) {
    const sample = pcm.readInt16LE(offset);
    sumSquares += sample * sample;
    samples += 1;
  }
  const rms = samples ? Math.sqrt(sumSquares / samples) : 0;
  return 20 * Math.log10(Math.max(rms, 1) / 32768);
}

export class CallLevelTracker {
  private readonly frames: AudioFrame[] = [];
  private readonly acceptedLevels: number[] = [];
  private noiseFloor = -60;
  private reference: number | null = null;

  get noiseFloorDb(): number {
    return this.noiseFloor;
  }

  get customerReferenceDb(): number | null {
    return this.reference;
  }

  pushFrame(
    timestampMs: number,
    db: number,
    inSpeech: boolean,
    updateNoiseFloor = true,
  ): void {
    this.frames.push({ timestampMs, db });
    const oldestTimestamp = timestampMs - AUDIO_LEVEL_WINDOW_MS;
    while (this.frames.length && this.frames[0].timestampMs < oldestTimestamp) {
      this.frames.shift();
    }

    if (!inSpeech && updateNoiseFloor && db <= this.noiseFloor + 15) {
      this.noiseFloor += (db - this.noiseFloor) * 0.02;
    }
  }

  utteranceLevel(startMs: number, endMs: number): {
    levelDb: number | null;
    snrDb: number | null;
    frames: number;
  } {
    const values = this.frames
      .filter((frame) => frame.timestampMs >= startMs - 300 && frame.timestampMs <= endMs)
      .map((frame) => frame.db);
    if (values.length < LEVEL_MIN_FRAMES) {
      return { levelDb: null, snrDb: null, frames: values.length };
    }

    const loudestCount = Math.ceil(values.length * 0.75);
    const loudest = [...values].sort((a, b) => b - a).slice(0, loudestCount);
    const levelDb = median(loudest);
    return {
      levelDb,
      snrDb: levelDb - this.noiseFloor,
      frames: values.length,
    };
  }

  recordCustomerUtterance(levelDb: number): void {
    this.acceptedLevels.push(levelDb);
    if (this.acceptedLevels.length > 5) this.acceptedLevels.shift();
    this.reference = this.acceptedLevels.length < 2 ? null : median(this.acceptedLevels);
  }

  relativeDb(levelDb: number): number | null {
    return this.reference === null ? null : levelDb - this.reference;
  }
}

export function classifyLevel(
  measurement: UtteranceLevelMeasurement | null | undefined,
): AudioLevelClass {
  if (
    !measurement
    || measurement.levelDb === null
    || measurement.snrDb === null
    || measurement.relativeDb === null
    || !Number.isFinite(measurement.levelDb)
    || !Number.isFinite(measurement.snrDb)
    || !Number.isFinite(measurement.relativeDb)
  ) {
    return 'unknown';
  }

  return measurement.snrDb < BACKGROUND_MIN_SNR_DB
    || measurement.relativeDb < BACKGROUND_MAX_RELATIVE_DB
    ? 'likely_background'
    : 'normal';
}
