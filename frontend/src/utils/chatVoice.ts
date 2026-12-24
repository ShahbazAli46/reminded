export const LEGACY_VOICE_PREFIX = 'voice-v1:';
export const R2_VOICE_PREFIX = 'voice-r2-v1:';

export interface R2VoiceRef {
  objectId: string;
  mediaIv: string;
  format: 'm4a' | 'webm';
  bars: number[];
}

export function normalizeVoiceBars(peaks: unknown): number[] {
  if (!Array.isArray(peaks)) return [];
  return peaks
    .slice(0, 32)
    .filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 28);
}

export function encodeR2VoiceRef(meta: {
  objectId: string;
  mediaIv: string;
  format?: string;
  peaks?: unknown;
}): string {
  const format = meta.format === 'webm' ? 'webm' : 'm4a';
  const bars = normalizeVoiceBars(meta.peaks);
  return `${R2_VOICE_PREFIX}${meta.objectId}:${meta.mediaIv}:${format}:${bars.join(',')}`;
}

export function tryEncodeR2VoiceRef(plaintext: string): string | null {
  if (!plaintext.startsWith('{')) return null;
  try {
    const metadata = JSON.parse(plaintext);
    if (
      metadata?.storage === 'r2' &&
      typeof metadata.objectId === 'string' &&
      typeof metadata.mediaIv === 'string' &&
      /^[a-f0-9]{24}$/i.test(metadata.mediaIv)
    ) {
      return encodeR2VoiceRef(metadata);
    }
  } catch {
    return null;
  }
  return null;
}

export function decodeR2VoiceRef(reference: string): R2VoiceRef | null {
  if (!reference.startsWith(R2_VOICE_PREFIX)) return null;
  const parts = reference.slice(R2_VOICE_PREFIX.length).split(':');
  if (parts.length < 3) return null;
  const [objectId, mediaIv, formatRaw, barsRaw = ''] = parts;
  if (!objectId || !/^[a-f0-9]{24}$/i.test(mediaIv)) return null;
  const format: 'm4a' | 'webm' = formatRaw === 'webm' ? 'webm' : 'm4a';
  const bars = barsRaw
    ? barsRaw
        .split(',')
        .filter(Boolean)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 28)
    : [];
  return { objectId, mediaIv, format, bars };
}

export function isVoiceRef(value: string): boolean {
  return value.startsWith(LEGACY_VOICE_PREFIX) || value.startsWith(R2_VOICE_PREFIX);
}

export function getVoiceBars(value: string): number[] | null {
  if (value.startsWith(R2_VOICE_PREFIX)) {
    const parsed = decodeR2VoiceRef(value);
    return parsed?.bars.length ? parsed.bars : null;
  }
  if (value.startsWith(LEGACY_VOICE_PREFIX)) {
    const raw = value.split(':')[2];
    const bars = raw ? raw.split(',').filter(Boolean).map(Number) : [];
    return bars.length ? bars : null;
  }
  return null;
}
