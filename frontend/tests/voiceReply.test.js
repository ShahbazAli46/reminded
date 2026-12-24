import { expect, mock, test } from 'bun:test';

const records = new Map(), files = new Map(), keys = new Map();
let downloadUrlCalls = 0;
let fetchCalls = 0;
let mockDownloadBytes = new Uint8Array();
mock.module('react-native', () => ({ Platform: { OS: 'android' } }));
mock.module('expo-crypto', () => ({ getRandomValues: bytes => crypto.getRandomValues(bytes) }));
mock.module('expo-secure-store', () => ({
  getItemAsync: async id => keys.get(id), setItemAsync: async (id, data) => keys.set(id, data),
}));
mock.module('expo-file-system', () => ({
  cacheDirectory: 'file:///cache/', documentDirectory: 'file:///docs/', EncodingType: { Base64: 'base64' },
  getInfoAsync: async uri => ({ exists: files.has(uri) }),
  readAsStringAsync: async uri => files.get(uri),
  writeAsStringAsync: async (uri, data) => files.set(uri, data),
  deleteAsync: async uri => files.delete(uri),
}));
mock.module('../src/services/localDatabase', () => ({ LocalDatabase: {
  getItem: async id => records.get(id), setItem: async (id, data) => records.set(id, data),
} }));
mock.module('../src/services/apiClient', () => ({ api: {
  createMediaDownloadUrl: async (_taskId, objectId) => {
    downloadUrlCalls++;
    return { data: { downloadUrl: `https://r2.test/${objectId}` } };
  },
} }));
const { CryptoService } = await import('../src/services/cryptoService');
const { waveform, prepareVoiceReply, openVoiceReply } = await import('../src/services/voiceReply');
const { toChatMessage } = await import('../src/services/chatSocket');
const { quoteMessage, encodeReply, decodeReply } = await import('../src/utils/chatReply');

test('encrypted replies keep the original author and excerpt on both devices', async () => {
  const key = CryptoService.generateTaskKey();
  const quote = quoteMessage({ id: 'a', senderId: 'me', isMe: true, type: 'text', content: 'First\nmessage' }, 7);
  expect(quote).toEqual({ id: 'a', senderId: '7', type: 'text', preview: 'First message' });
  const { ciphertext, iv } = await CryptoService.encryptText(encodeReply('Second', quote), key);
  const row = { id: 'b', sender_id: 7, message_type: 'text', encrypted_content: ciphertext, content_iv: iv };
  for (const user of [7, 8]) {
    expect(await toChatMessage(row, user, key)).toMatchObject({ content: 'Second', replyTo: quote, isMe: user === 7 });
  }
});

test('voice quotes omit audio, text is bounded, and unquoted messages stay readable', () => {
  const voice = quoteMessage({ id: 'v', senderId: '8', type: 'voice', content: 'data:audio/mp4;base64,abc' }, 7);
  expect(voice.preview).toBe('Voice message');
  const metadata = JSON.stringify({ storage: 'r2', replyTo: voice });
  expect(decodeReply('voice', metadata)).toEqual({ content: metadata, replyTo: voice });
  expect(quoteMessage({ id: 's', type: 'system' }, 7)).toBeUndefined();
  expect(quoteMessage({ id: 't', type: 'text', content: 'a'.repeat(500) }, 7).preview.length).toBe(120);
  for (const text of ['Hello', '{"text":"test"}', 'remindd-reply-v1:example']) {
    expect(decodeReply('text', encodeReply(text)).content).toBe(text);
  }
});

test('voice reply survives encrypted chat delivery and cleans up temporary playback', async () => {
  const key = CryptoService.generateTaskKey();
  await CryptoService.saveTaskKey('task1', key);
  const audio = Buffer.from('sample recording').toString('base64');
  files.set('clip', audio);
  const peaks = waveform(Array.from({ length: 64 }, (_, i) => i % 25));
  expect(peaks.length).toBe(32);
  expect(peaks.slice(0, 3)).toEqual([1, 3, 5]);
  const content = await prepareVoiceReply('clip', peaks);
  const { ciphertext, iv } = await CryptoService.encryptText(content, key);
  const message = await toChatMessage({ id: 'reply', task_id: 'task1', message_type: 'voice',
    sender_id: 7, encrypted_content: ciphertext, content_iv: iv, voice_duration_seconds: 8 }, 8, key);
  expect(message.content).toBe('voice-v1:' + iv + ':' + peaks.join(','));
  expect(records.get('voice:task1:' + iv)).toBe(ciphertext);
  const clip = await openVoiceReply('task1', message.content);
  expect(files.get(clip.uri)).toBe(audio);
  await clip.dispose();
  expect(files.has(clip.uri)).toBe(false);
  await expect(openVoiceReply('task2', message.content)).rejects.toThrow();
  records.set('voice:task1:' + iv, ciphertext.slice(2));
  await expect(openVoiceReply('task1', message.content)).rejects.toThrow();
});

test('empty and oversized clips are rejected before posting', async () => {
  files.set('empty', '');
  files.set('large', 'A'.repeat(440004));
  await expect(prepareVoiceReply('empty', [])).rejects.toThrow();
  await expect(prepareVoiceReply('large', [])).rejects.toThrow();
});

test('R2 voice notes stay metadata-only on decode, deduplicate downloads, and replay offline', async () => {
  const key = CryptoService.generateTaskKey();
  await CryptoService.saveTaskKey('task-r2', key);
  const rawAudio = new Uint8Array(Buffer.from('r2-sample-audio'));
  const encryptedAudio = await CryptoService.encryptBytes(rawAudio, key);
  mockDownloadBytes = encryptedAudio.ciphertext;

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetchCalls++;
    await new Promise(resolve => setTimeout(resolve, 10));
    return { ok: true, arrayBuffer: async () => mockDownloadBytes.slice().buffer };
  };

  try {
    const peaks = [2, 6, 12, 8];
    const metaJson = JSON.stringify({
      storage: 'r2',
      objectId: '11111111-1111-1111-1111-111111111111',
      mediaIv: encryptedAudio.iv,
      format: 'm4a',
      peaks,
    });
    const encryptedMeta = await CryptoService.encryptText(metaJson, key);

    downloadUrlCalls = 0;
    fetchCalls = 0;
    const message = await toChatMessage({
      id: 'voice-r2-msg',
      task_id: 'task-r2',
      sender_id: 7,
      message_type: 'voice',
      encrypted_content: encryptedMeta.ciphertext,
      content_iv: encryptedMeta.iv,
      voice_duration_seconds: 5,
    }, 8, key);

    expect(message.content).toBe(`voice-r2-v1:11111111-1111-1111-1111-111111111111:${encryptedAudio.iv}:m4a:2,6,12,8`);
    expect(downloadUrlCalls).toBe(0);
    expect(fetchCalls).toBe(0);

    // Two concurrent taps trigger a single R2 download.
    const [clipA, clipB] = await Promise.all([
      openVoiceReply('task-r2', message.content, 8),
      openVoiceReply('task-r2', message.content, 8),
    ]);
    expect(downloadUrlCalls).toBe(1);
    expect(fetchCalls).toBe(1);
    expect(files.get(clipA.uri)).toBe(Buffer.from('r2-sample-audio').toString('base64'));
    await clipA.dispose();
    await clipB.dispose();

    // Replay hits TaskPhotoStore with zero network requests.
    const replay = await openVoiceReply('task-r2', message.content, 8);
    expect(downloadUrlCalls).toBe(1);
    expect(fetchCalls).toBe(1);
    expect(files.get(replay.uri)).toBe(Buffer.from('r2-sample-audio').toString('base64'));
    await replay.dispose();
  } finally {
    globalThis.fetch = originalFetch;
  }
});
