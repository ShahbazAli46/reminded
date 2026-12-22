import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
const files = new Map(), secure = new Map();
const originalFetch = globalThis.fetch;
const sample = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
let uploaded, downloads, key;
mock.module('react-native', () => ({ Platform: { OS: 'android' } }));
mock.module('expo-crypto', () => ({ getRandomValues: bytes => crypto.getRandomValues(bytes) }));
mock.module('expo-secure-store', () => ({
  getItemAsync: async id => secure.get(id), setItemAsync: async (id, value) => secure.set(id, value),
}));
mock.module('expo-file-system', () => ({
  documentDirectory: 'file:///private/',
  getInfoAsync: async path => ({ exists: files.has(path) }),
  writeAsStringAsync: async (path, data) => files.set(path, data),
  readAsStringAsync: async path => files.get(path),
  deleteAsync: async path => files.delete(path),
}));
mock.module('../src/services/apiClient', () => ({ api: {
  createMediaUploadUrl: async () => ({ data: { objectId: 'object', uploadUrl: 'upload', uploadProof: 'receipt', headers: {} } }),
  uploadEncryptedMedia: async (_, bytes) => { uploaded = bytes; },
  createMediaDownloadUrl: async (taskId, objectId) => {
    downloads.push([taskId, objectId]);
    return { data: { downloadUrl: 'download' } };
  },
} }));

const { CryptoService } = await import('../src/services/cryptoService');
const { TaskPhotoStore } = await import('../src/services/taskPhotoStore');
const { saveTaskPhoto, loadTaskPhoto, restoreLocalPhoto } = await import('../src/services/encryptedMediaService');

beforeEach(async () => {
  files.clear(); secure.clear(); uploaded = null; downloads = [];
  key = CryptoService.generateTaskKey();
  await CryptoService.saveTaskKey('task_1', key);
  globalThis.fetch = async uri => {
    if (uri === 'download') return new Response(uploaded);
    if (uri === 'picker') return new Response(Buffer.from(sample.split(',')[1], 'base64'));
    throw new Error('Unexpected request');
  };
});
afterEach(() => { globalThis.fetch = originalFetch; });

test('personal photo is stored encrypted, reopens offline and stays scoped to its account', async () => {
  const { iv, objectId } = await saveTaskPhoto(7, 'task_1', 'picker', key, false);
  expect(objectId).toBeUndefined();
  expect(uploaded).toBeNull();
  expect([...files.values()][0]).not.toContain(sample.split(',')[1]);
  expect(await loadTaskPhoto(7, 'task_1', iv)).toBe(sample);
  await expect(loadTaskPhoto(8, 'task_1', iv)).rejects.toThrow();
  await TaskPhotoStore.remove(7, 'task_1', iv);
  expect(files.size).toBe(0);
});

test('shared photo opens locally and downloads encrypted bytes for a second participant', async () => {
  const { iv, objectId, uploadProof } = await saveTaskPhoto(7, 'task_1', 'picker', key, true);
  expect(uploadProof).toBe('receipt');
  expect(await loadTaskPhoto(7, 'task_1', iv, objectId)).toBe(sample);
  expect(downloads).toEqual([]);
  expect(await loadTaskPhoto(8, 'task_1', iv, objectId)).toBe(sample);
  expect(downloads).toEqual([['task_1', 'object']]);
});

test('a local copy selected for an older reminder is readable using its original reference', async () => {
  const iv = 'a'.repeat(24);
  await restoreLocalPhoto(7, 'task_1', iv, 'picker');
  expect(await loadTaskPhoto(7, 'task_1', iv, 'old-object')).toBe(sample);
  expect(downloads).toEqual([]);
  expect(uploaded).toBeNull();
});

test('missing task key stops loading before any network request', async () => {
  await expect(loadTaskPhoto(7, 'missing', 'b'.repeat(24), 'object')).rejects.toThrow('Task key unavailable');
  expect(downloads).toEqual([]);
});

test('repeated and concurrent opens download a shared attachment once, then reopen offline', async () => {
  const { iv, objectId } = await saveTaskPhoto(7, 'task_1', 'picker', key, true);
  const open = () => loadTaskPhoto(8, 'task_1', iv, objectId);
  expect(await Promise.all([open(), open()])).toEqual([sample, sample]);
  expect((await TaskPhotoStore.read(8, 'task_1', iv)).ciphertext).toEqual(uploaded);
  globalThis.fetch = async () => { throw new Error('offline'); };
  expect(await open()).toBe(sample);
  expect(downloads).toEqual([['task_1', 'object']]);
});

test('an interrupted download can retry and never replaces a good local copy', async () => {
  const { iv, objectId } = await saveTaskPhoto(7, 'task_1', 'picker', key, true);
  const fetchPhoto = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 503 });
  await expect(loadTaskPhoto(8, 'task_1', iv, objectId)).rejects.toThrow('Could not download');
  expect(await TaskPhotoStore.read(8, 'task_1', iv)).toBeNull();
  expect(await loadTaskPhoto(7, 'task_1', iv, objectId)).toBe(sample);
  globalThis.fetch = fetchPhoto;
  expect(await loadTaskPhoto(8, 'task_1', iv, objectId)).toBe(sample);
  expect(downloads).toHaveLength(2);
});
