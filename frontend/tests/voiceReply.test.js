import { expect, mock, test } from 'bun:test';

const records = new Map(), files = new Map(), keys = new Map();
mock.module('react-native', () => ({ Platform: { OS: 'android' } }));
mock.module('expo-crypto', () => ({ getRandomValues: bytes => crypto.getRandomValues(bytes) }));
mock.module('expo-secure-store', () => ({
  getItemAsync: async id => keys.get(id), setItemAsync: async (id, data) => keys.set(id, data),
}));
mock.module('expo-file-system', () => ({
  cacheDirectory: 'file:///cache/', EncodingType: { Base64: 'base64' },
  readAsStringAsync: async uri => files.get(uri),
  writeAsStringAsync: async (uri, data) => files.set(uri, data),
  deleteAsync: async uri => files.delete(uri),
}));
mock.module('../src/services/localDatabase', () => ({ LocalDatabase: {
  getItem: async id => records.get(id), setItem: async (id, data) => records.set(id, data),
} }));
mock.module('../src/services/apiClient', () => ({ api: {} }));
const { CryptoService } = await import('../src/services/cryptoService');
const { waveform, prepareVoiceReply, openVoiceReply } = await import('../src/services/voiceReply');
const { toChatMessage } = await import('../src/services/chatSocket');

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
