import { fromByteArray } from 'base64-js';
import { TaskPhotoStore } from './taskPhotoStore';
import { api } from './apiClient';
import { CryptoService } from './cryptoService';

export interface EncryptedMediaReference {
  objectId: string;
  uploadProof?: string;
  iv: string;
  contentType: 'application/octet-stream';
  size: number;
}

/**
 * Reads a local file, encrypts it with the task key, and uploads only ciphertext
 * to the private R2 bucket. V1 intentionally keeps the file in memory and is
 * limited by the backend's 50 MB upload limit.
 */
export async function encryptAndUploadMedia(
  taskId: string | undefined,
  localUri: string,
  taskKey: Uint8Array,
): Promise<EncryptedMediaReference> {
  return uploadMedia(taskId, await encryptLocalFile(localUri, taskKey));
}

async function encryptLocalFile(localUri: string, taskKey: Uint8Array) {
  const source = await fetch(localUri);
  if (!source.ok) throw new Error('Could not read local media file');
  return CryptoService.encryptBytes(new Uint8Array(await source.arrayBuffer()), taskKey);
}

async function uploadMedia(taskId: string | undefined, encrypted: { ciphertext: Uint8Array; iv: string }): Promise<EncryptedMediaReference> {
  const uploadResponse = await api.createMediaUploadUrl(taskId, encrypted.ciphertext.byteLength);
  const upload = uploadResponse.data;

  await api.uploadEncryptedMedia(upload.uploadUrl, encrypted.ciphertext, upload.headers['Content-Type']);
  return {
    objectId: upload.objectId,
    uploadProof: upload.uploadProof,
    iv: encrypted.iv,
    contentType: 'application/octet-stream',
    size: encrypted.ciphertext.byteLength,
  };
}

async function downloadEncryptedMedia(taskId: string, objectId: string): Promise<Uint8Array> {
  const response = await api.createMediaDownloadUrl(taskId, objectId);
  const download = await fetch(response.data.downloadUrl);
  if (!download.ok) throw new Error('Could not download encrypted media');
  return new Uint8Array(await download.arrayBuffer());
}

export async function saveTaskPhoto(
  account: number | null, taskId: string, uri: string, taskKey: Uint8Array, shared: boolean,
): Promise<Partial<EncryptedMediaReference> & { iv: string }> {
  const encrypted = await encryptLocalFile(uri, taskKey);
  const reference = shared ? await uploadMedia(undefined, encrypted) : { iv: encrypted.iv };
  await TaskPhotoStore.save(account, taskId, encrypted.iv, encrypted.iv, encrypted.ciphertext);
  return reference;
}

export async function restoreLocalPhoto(account: number | null, taskId: string, reference: string, uri: string) {
  const key = await CryptoService.loadTaskKey(taskId);
  if (!key) throw new Error('Task key unavailable');
  const encrypted = await encryptLocalFile(uri, key);
  await TaskPhotoStore.save(account, taskId, reference, encrypted.iv, encrypted.ciphertext);
}

function imageUri(bytes: Uint8Array) {
  const type = bytes[0] === 0x89 ? 'png' : bytes[0] === 0x47 ? 'gif'
    : bytes[0] === 0x52 ? 'webp' : bytes[4] === 0x66 && bytes[5] === 0x74 ? 'heic' : 'jpeg';
  return `data:image/${type};base64,${fromByteArray(bytes)}`;
}

const loadingPhotos = new Map<string, Promise<string>>();

export function loadTaskPhoto(
  account: number | null, taskId: string, iv: string, objectId?: string,
): Promise<string> {
  const id = JSON.stringify([account, taskId, iv, objectId]);
  const pending = loadingPhotos.get(id);
  if (pending) return pending;
  const request = readTaskPhoto(account, taskId, iv, objectId).finally(() => loadingPhotos.delete(id));
  loadingPhotos.set(id, request);
  return request;
}

async function readTaskPhoto(
  account: number | null, taskId: string, iv: string, objectId?: string,
): Promise<string> {
  const key = await CryptoService.loadTaskKey(taskId);
  if (!key) throw new Error('Task key unavailable');
  try {
    const local = await TaskPhotoStore.read(account, taskId, iv);
    if (local) return imageUri(await CryptoService.decryptBytes(local.ciphertext, local.iv, key));
  } catch (error) {
    if (!objectId) throw error;
  }
  if (!objectId) throw new Error('No local copy of this photo');
  const ciphertext = await downloadEncryptedMedia(taskId, objectId);
  const photo = await CryptoService.decryptBytes(ciphertext, iv, key);
  // Only cache authenticated bytes. Display the photo even if the device is full.
  await TaskPhotoStore.save(account, taskId, iv, iv, ciphertext).catch(() => {});
  return imageUri(photo);
}
