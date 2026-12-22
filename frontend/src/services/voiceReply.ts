import { Platform } from 'react-native';
import { fromByteArray } from 'base64-js';
import { CryptoService } from './cryptoService';
import { LocalDatabase } from './localDatabase';

// Keep the encrypted hex payload below 1 MiB, including base64 and JSON overhead.
const maxBytes = 330_000;
const prefix = 'voice-v1:';

export function waveform(samples: number[]) {
  const count = Math.min(32, samples.length);
  return Array.from({ length: count }, (_, i) => Math.max(...samples.slice(
    Math.floor(i * samples.length / count), Math.floor((i + 1) * samples.length / count)
  )));
}

export async function prepareVoiceReply(uri: string, peaks: number[]) {
  let audio: string;
  if (Platform.OS === 'web') {
    const response = await fetch(uri);
    if (!response.ok) throw new Error('Cannot read recording');
    audio = fromByteArray(new Uint8Array(await response.arrayBuffer()));
  } else {
    const fs = require('expo-file-system') as typeof import('expo-file-system');
    audio = await fs.readAsStringAsync(uri, { encoding: fs.EncodingType.Base64 });
  }
  if (!audio || audio.length > Math.ceil(maxBytes / 3) * 4) throw new Error('Invalid recording size');
  return JSON.stringify({ format: Platform.OS === 'web' ? 'webm' : 'm4a', audio, peaks });
}

// One SQLite row per encrypted clip keeps the shared chat row small.
export async function cacheVoiceReply(taskId: string, ciphertext: string, iv: string, plaintext: string) {
  if (!taskId || !/^[a-f0-9]{24}$/i.test(iv) || ciphertext.length > 900_000) {
    throw new Error('Invalid voice reply');
  }
  const { peaks } = JSON.parse(plaintext);
  const bars = Array.isArray(peaks) ? peaks.slice(0, 32).filter(n => Number.isInteger(n) && n >= 0 && n <= 28) : [];
  await LocalDatabase.setItem(`voice:${taskId}:${iv}`, ciphertext);
  return prefix + iv + ':' + bars.join(',');
}

export async function openVoiceReply(taskId: string, reference: string) {
  if (!reference.startsWith(prefix)) throw new Error('Unknown recording');
  const iv = reference.slice(prefix.length).split(':')[0];
  if (!/^[a-f0-9]{24}$/i.test(iv)) throw new Error('Invalid recording');
  const key = await CryptoService.loadTaskKey(taskId);
  const ciphertext = await LocalDatabase.getItem(`voice:${taskId}:${iv}`);
  if (!key || !ciphertext) throw new Error('Missing recording or key');
  const content = await CryptoService.decryptText(ciphertext, iv, key);
  const { format, audio } = JSON.parse(content);
  if (!['m4a', 'webm'].includes(format) || typeof audio !== 'string' || !audio.length) {
    throw new Error('Invalid recording');
  }
  if (Platform.OS === 'web') {
    return { uri: `data:audio/${format === 'm4a' ? 'mp4' : 'webm'};base64,${audio}`, dispose: async () => {} };
  }
  const fs = require('expo-file-system') as typeof import('expo-file-system');
  if (!fs.cacheDirectory) throw new Error('No playback storage');
  const uri = `${fs.cacheDirectory}reply-${iv}-${Date.now()}.${format}`;
  await fs.writeAsStringAsync(uri, audio, { encoding: fs.EncodingType.Base64 });
  return { uri, dispose: () => fs.deleteAsync(uri, { idempotent: true }) };
}
