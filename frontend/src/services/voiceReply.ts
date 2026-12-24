import { Platform } from 'react-native';
import { fromByteArray } from 'base64-js';
import { api } from './apiClient';
import { CryptoService } from './cryptoService';
import { LocalDatabase } from './localDatabase';
import { TaskPhotoStore } from './taskPhotoStore';
import {
  LEGACY_VOICE_PREFIX,
  R2_VOICE_PREFIX,
  decodeR2VoiceRef,
  encodeR2VoiceRef,
  normalizeVoiceBars,
} from '../utils/chatVoice';

// Keep the encrypted hex payload below 1 MiB, including base64 and JSON overhead.
const maxBytes = 330_000;
const inFlightVoiceDownloads = new Map<string, Promise<Uint8Array>>();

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

export async function uploadAndCacheVoiceReply(
  account: number | null,
  taskId: string,
  uri: string,
  peaks: number[],
  taskKey: Uint8Array,
): Promise<{ objectId: string; uploadProof?: string; mediaIv: string; format: 'm4a' | 'webm'; localRef: string }> {
  const source = await fetch(uri);
  if (!source.ok) throw new Error('Cannot read recording');
  const bytes = new Uint8Array(await source.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > maxBytes) throw new Error('Invalid recording size');

  const encrypted = await CryptoService.encryptBytes(bytes, taskKey);
  const uploadResponse = await api.createMediaUploadUrl(taskId, encrypted.ciphertext.byteLength);
  const upload = uploadResponse.data;
  await api.uploadEncryptedMedia(upload.uploadUrl, encrypted.ciphertext, upload.headers['Content-Type']);

  // Save ciphertext locally under the exact same mediaIv key used by receivers.
  await TaskPhotoStore.save(account, taskId, encrypted.iv, encrypted.iv, encrypted.ciphertext).catch(() => {});

  const format: 'm4a' | 'webm' = Platform.OS === 'web' ? 'webm' : 'm4a';
  const localRef = encodeR2VoiceRef({
    objectId: upload.objectId,
    mediaIv: encrypted.iv,
    format,
    peaks,
  });
  return {
    objectId: upload.objectId,
    uploadProof: upload.uploadProof,
    mediaIv: encrypted.iv,
    format,
    localRef,
  };
}

// One SQLite row per legacy inline encrypted clip keeps the shared chat row small.
export async function cacheVoiceReply(taskId: string, ciphertext: string, iv: string, plaintext: string) {
  if (!taskId || !/^[a-f0-9]{24}$/i.test(iv) || ciphertext.length > 900_000) {
    throw new Error('Invalid voice reply');
  }
  const { peaks } = JSON.parse(plaintext);
  const bars = normalizeVoiceBars(peaks);
  await LocalDatabase.setItem(`voice:${taskId}:${iv}`, ciphertext);
  return LEGACY_VOICE_PREFIX + iv + ':' + bars.join(',');
}

async function writeTempVoiceFile(id: string, format: 'm4a' | 'webm', base64Audio: string) {
  if (Platform.OS === 'web') {
    return { uri: `data:audio/${format === 'm4a' ? 'mp4' : 'webm'};base64,${base64Audio}`, dispose: async () => {} };
  }
  const fs = require('expo-file-system') as typeof import('expo-file-system');
  if (!fs.cacheDirectory) throw new Error('No playback storage');
  const uri = `${fs.cacheDirectory}reply-${id}-${Date.now()}.${format}`;
  await fs.writeAsStringAsync(uri, base64Audio, { encoding: fs.EncodingType.Base64 });
  return { uri, dispose: () => fs.deleteAsync(uri, { idempotent: true }) };
}

async function readOrDownloadVoiceBytes(
  account: number | null,
  taskId: string,
  objectId: string,
  mediaIv: string,
  key: Uint8Array,
): Promise<Uint8Array> {
  // 1. Check encrypted disk cache first — zero API calls on replay or sender playback.
  try {
    const local = await TaskPhotoStore.read(account, taskId, mediaIv);
    if (local) return CryptoService.decryptBytes(local.ciphertext, local.iv, key);
  } catch {
    // Fall through to remote download if local copy is missing or unreadable.
  }

  // 2. Deduplicate concurrent taps on the same voice objectId.
  const dlKey = JSON.stringify([account, taskId, objectId]);
  let promise = inFlightVoiceDownloads.get(dlKey);
  if (!promise) {
    promise = (async () => {
      const response = await api.createMediaDownloadUrl(taskId, objectId);
      const download = await fetch(response.data.downloadUrl);
      if (!download.ok) throw new Error('Could not download voice media');
      const ciphertext = new Uint8Array(await download.arrayBuffer());
      const plaintext = await CryptoService.decryptBytes(ciphertext, mediaIv, key);
      await TaskPhotoStore.save(account, taskId, mediaIv, mediaIv, ciphertext).catch(() => {});
      return plaintext;
    })().finally(() => {
      inFlightVoiceDownloads.delete(dlKey);
    });
    inFlightVoiceDownloads.set(dlKey, promise);
  }
  return promise;
}

export async function openVoiceReply(taskId: string, reference: string, account: number | null = null) {
  if (reference.startsWith(R2_VOICE_PREFIX)) {
    const meta = decodeR2VoiceRef(reference);
    if (!meta) throw new Error('Invalid recording');
    const key = await CryptoService.loadTaskKey(taskId);
    if (!key) throw new Error('Missing recording or key');
    const audioBytes = await readOrDownloadVoiceBytes(account, taskId, meta.objectId, meta.mediaIv, key);
    return writeTempVoiceFile(meta.mediaIv, meta.format, fromByteArray(audioBytes));
  }

  if (!reference.startsWith(LEGACY_VOICE_PREFIX)) throw new Error('Unknown recording');
  const iv = reference.slice(LEGACY_VOICE_PREFIX.length).split(':')[0];
  if (!/^[a-f0-9]{24}$/i.test(iv)) throw new Error('Invalid recording');
  const key = await CryptoService.loadTaskKey(taskId);
  const ciphertext = await LocalDatabase.getItem(`voice:${taskId}:${iv}`);
  if (!key || !ciphertext) throw new Error('Missing recording or key');
  const content = await CryptoService.decryptText(ciphertext, iv, key);
  const { format, audio } = JSON.parse(content);
  if (!['m4a', 'webm'].includes(format) || typeof audio !== 'string' || !audio.length) {
    throw new Error('Invalid recording');
  }
  return writeTempVoiceFile(iv, format as 'm4a' | 'webm', audio);
}
