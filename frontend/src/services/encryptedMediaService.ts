import { api } from './apiClient';
import { CryptoService } from './cryptoService';

export interface EncryptedMediaReference {
  objectId: string;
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
  const source = await fetch(localUri);
  if (!source.ok) throw new Error('Could not read local media file');
  const plaintext = new Uint8Array(await source.arrayBuffer());
  const encrypted = await CryptoService.encryptBytes(plaintext, taskKey);
  const uploadResponse = await api.createMediaUploadUrl(taskId, encrypted.ciphertext.byteLength);
  const upload = uploadResponse.data;

  await api.uploadEncryptedMedia(upload.uploadUrl, encrypted.ciphertext, upload.headers['Content-Type']);
  return {
    objectId: upload.objectId,
    iv: encrypted.iv,
    contentType: 'application/octet-stream',
    size: encrypted.ciphertext.byteLength,
  };
}

export async function downloadAndDecryptMedia(
  taskId: string,
  objectId: string,
  iv: string,
  taskKey: Uint8Array,
): Promise<Uint8Array> {
  const response = await api.createMediaDownloadUrl(taskId, objectId);
  const download = await fetch(response.data.downloadUrl);
  if (!download.ok) throw new Error('Could not download encrypted media');
  const ciphertext = new Uint8Array(await download.arrayBuffer());
  return CryptoService.decryptBytes(ciphertext, iv, taskKey);
}
