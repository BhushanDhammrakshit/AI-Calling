function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

function validateUrl(name: string, protocol: 'https:' | 'wss:'): void {
  const value = requireEnv(name);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid URL`);
  }
  if (url.protocol !== protocol) {
    throw new Error(`${name} must use ${protocol}`);
  }
}

export function validateWorkerEnvironment(): void {
  for (const name of [
    'API_PUBLIC_URL',
    'AGENTSTREAM_PUBLIC_URL',
    'AGENTSTREAM_SECRET',
    'REDIS_URL',
    'PLIVO_AUTH_ID',
    'PLIVO_AUTH_TOKEN',
    'PLIVO_CALLER_ID',
    'SARVAM_API_KEY',
  ]) {
    requireEnv(name);
  }
  validateUrl('API_PUBLIC_URL', 'https:');
  validateUrl('AGENTSTREAM_PUBLIC_URL', 'wss:');
  let redisUrl: URL;
  try {
    redisUrl = new URL(requireEnv('REDIS_URL'));
  } catch {
    throw new Error('REDIS_URL must be a valid Redis URL');
  }
  if (!['redis:', 'rediss:'].includes(redisUrl.protocol)) {
    throw new Error('REDIS_URL must use redis:// or rediss://');
  }
  if (
    process.env.NODE_ENV === 'production'
    && ['localhost', '127.0.0.1', '::1', '[::1]'].includes(redisUrl.hostname)
  ) {
    throw new Error('REDIS_URL must point to a reachable managed Redis service in production, not localhost');
  }
  if ((process.env.AGENTSTREAM_SECRET?.length ?? 0) < 32) {
    throw new Error('AGENTSTREAM_SECRET must contain at least 32 characters');
  }
  const port = Number(process.env.PORT ?? process.env.AGENTSTREAM_PORT ?? 3002);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT or AGENTSTREAM_PORT must be an integer between 1 and 65535');
  }
  const sttMode = process.env.SARVAM_STT_MODE ?? 'legacy';
  if (sttMode !== 'realtime' && sttMode !== 'legacy') {
    throw new Error('SARVAM_STT_MODE must be realtime or legacy');
  }
  const sttModel = process.env.SARVAM_STT_MODEL ?? 'saaras:v4';
  const allowedSttModels = sttMode === 'realtime'
    ? ['saaras:v4', 'saaras:v3-realtime']
    : ['saaras:v4', 'saaras:v3'];
  if (!allowedSttModels.includes(sttModel)) {
    throw new Error(`SARVAM_STT_MODEL must be ${allowedSttModels.join(' or ')} for ${sttMode} STT`);
  }
  const sttLanguageCode = process.env.SARVAM_STT_LANGUAGE_CODE;
  if (
    sttLanguageCode
    && !['auto', 'unknown', 'en-IN', 'hi-IN', 'mr-IN', 'gu-IN', 'ta-IN', 'te-IN', 'kn-IN', 'bn-IN'].includes(sttLanguageCode)
  ) {
    throw new Error('SARVAM_STT_LANGUAGE_CODE must be auto, unknown, or a supported Indian language code');
  }
  const ttsModel = process.env.SARVAM_TTS_MODEL ?? 'bulbul:v4-flash';
  if (ttsModel !== 'bulbul:v4-flash' && ttsModel !== 'bulbul:v3') {
    throw new Error('SARVAM_TTS_MODEL must be bulbul:v4-flash or bulbul:v3');
  }
  const speaker = process.env.SARVAM_TTS_SPEAKER
    ?? (ttsModel === 'bulbul:v4-flash' ? 'shubh_enhi_ads' : 'shubh');
  if (
    (ttsModel === 'bulbul:v4-flash' && !speaker.includes('_'))
    || (ttsModel === 'bulbul:v3' && speaker.includes('_'))
  ) {
    throw new Error('SARVAM_TTS_SPEAKER is incompatible with SARVAM_TTS_MODEL');
  }
  const silenceTimeout = Number(process.env.CALL_SILENCE_TIMEOUT_MS ?? 8000);
  if (!Number.isFinite(silenceTimeout) || silenceTimeout < 5000 || silenceTimeout > 10_000) {
    throw new Error('CALL_SILENCE_TIMEOUT_MS must be between 5000 and 10000');
  }
  const extensionLimit = Number(process.env.PAYMENT_EXTENSION_LIMIT_DAYS ?? 30);
  if (!Number.isFinite(extensionLimit) || extensionLimit < 0) {
    throw new Error('PAYMENT_EXTENSION_LIMIT_DAYS must be a non-negative number');
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: process.env.BUSINESS_TIME_ZONE ?? 'Asia/Kolkata' });
  } catch {
    throw new Error('BUSINESS_TIME_ZONE is invalid');
  }
}
