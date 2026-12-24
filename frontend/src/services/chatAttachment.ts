import { fromByteArray } from 'base64-js';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { api } from './apiClient';
import { CryptoService } from './cryptoService';
import { TaskPhotoStore } from './taskPhotoStore';
import {
  FILE_PREFIX,
  MAX_ATTACHMENT_BYTES,
  encodeFileAttachment,
  decodeFileAttachment,
  type FileAttachmentMeta,
} from '../utils/chatFile';
export { FILE_PREFIX, MAX_ATTACHMENT_BYTES, encodeFileAttachment, decodeFileAttachment, type FileAttachmentMeta };

export interface PickedAttachment {
  uri: string;
  fileName: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'document';
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_');
  return cleaned.slice(0, 80) || 'attachment';
}

function isImageMime(mime?: string, name?: string): boolean {
  if (mime && mime.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|heic|heif)$/i.test(name || '');
}

export async function pickImageAttachment(): Promise<PickedAttachment | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    quality: 0.85,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  const fileName = asset.fileName || `photo_${Date.now()}.jpg`;
  const mimeType = asset.mimeType || 'image/jpeg';
  let size = asset.fileSize || 0;
  if (!size && Platform.OS !== 'web') {
    const info = await FileSystem.getInfoAsync(asset.uri);
    if (info.exists && 'size' in info) size = info.size || 0;
  }
  if (size > MAX_ATTACHMENT_BYTES) {
    throw new Error('File is larger than 20 MB.');
  }
  return { uri: asset.uri, fileName, mimeType, size, kind: 'image' };
}

export async function pickDocumentAttachment(): Promise<PickedAttachment | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  const fileName = asset.name || `document_${Date.now()}`;
  const mimeType = asset.mimeType || 'application/octet-stream';
  let size = asset.size || 0;
  if (!size && Platform.OS !== 'web') {
    const info = await FileSystem.getInfoAsync(asset.uri);
    if (info.exists && 'size' in info) size = info.size || 0;
  }
  if (size > MAX_ATTACHMENT_BYTES) {
    throw new Error('File is larger than 20 MB.');
  }
  return {
    uri: asset.uri,
    fileName,
    mimeType,
    size,
    kind: isImageMime(mimeType, fileName) ? 'image' : 'document',
  };
}

export async function uploadAndCacheChatAttachment(
  account: number | null,
  taskId: string,
  attachment: PickedAttachment,
  taskKey: Uint8Array,
): Promise<{ objectId: string; uploadProof?: string; mediaIv: string; size: number }> {
  const response = await fetch(attachment.uri);
  if (!response.ok) throw new Error('Could not read selected file');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0) throw new Error('Selected file is empty');
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES) throw new Error('File is larger than 20 MB.');

  const encrypted = await CryptoService.encryptBytes(bytes, taskKey);
  const uploadResponse = await api.createMediaUploadUrl(taskId, encrypted.ciphertext.byteLength);
  const upload = uploadResponse.data;
  await api.uploadEncryptedMedia(upload.uploadUrl, encrypted.ciphertext, upload.headers['Content-Type']);

  // Save encrypted bytes locally so the sender never downloads their own attachment.
  await TaskPhotoStore.save(account, taskId, encrypted.iv, encrypted.iv, encrypted.ciphertext).catch(() => {});

  // Warm in-memory preview cache for images.
  if (attachment.kind === 'image') {
    rememberMemoryImage(memoryKey(account, taskId, encrypted.iv), dataUriFromBytes(bytes, attachment.mimeType));
  }

  return {
    objectId: upload.objectId,
    uploadProof: upload.uploadProof,
    mediaIv: encrypted.iv,
    size: bytes.byteLength,
  };
}

function dataUriFromBytes(bytes: Uint8Array, mimeType: string): string {
  const safeMime = mimeType && mimeType.startsWith('image/') ? mimeType : 'image/jpeg';
  return `data:${safeMime};base64,${fromByteArray(bytes)}`;
}

const MAX_MEMORY_IMAGES = 8;
const memoryImageCache = new Map<string, string>();
const inFlightDownloads = new Map<string, Promise<Uint8Array>>();

function memoryKey(account: number | null, taskId: string, mediaIv: string): string {
  return JSON.stringify([account, taskId, mediaIv]);
}

function rememberMemoryImage(key: string, uri: string) {
  memoryImageCache.delete(key);
  memoryImageCache.set(key, uri);
  if (memoryImageCache.size > MAX_MEMORY_IMAGES) {
    const oldest = memoryImageCache.keys().next().value;
    if (oldest !== undefined) memoryImageCache.delete(oldest);
  }
}

export function getCachedChatImageUri(account: number | null, taskId: string, mediaIv: string): string | null {
  const key = memoryKey(account, taskId, mediaIv);
  const hit = memoryImageCache.get(key);
  if (!hit) return null;
  memoryImageCache.delete(key);
  memoryImageCache.set(key, hit);
  return hit;
}

export function clearChatAttachmentMemoryCache(): void {
  memoryImageCache.clear();
}

async function readOrDownloadDecryptedBytes(
  account: number | null,
  taskId: string,
  meta: FileAttachmentMeta,
): Promise<Uint8Array> {
  const key = await CryptoService.loadTaskKey(taskId);
  if (!key) throw new Error('Encryption key unavailable for this reminder');

  // 1. Strict disk cache check first — 0 API calls once cached!
  try {
    const local = await TaskPhotoStore.read(account, taskId, meta.mediaIv);
    if (local) return CryptoService.decryptBytes(local.ciphertext, local.iv, key);
  } catch {
    // Fall through to remote download if local file is missing/corrupted.
  }

  // 2. Download once from R2, decrypt, and persist encrypted bytes on disk.
  const dlKey = memoryKey(account, taskId, meta.mediaIv);
  let promise = inFlightDownloads.get(dlKey);
  if (!promise) {
    promise = (async () => {
      const dl = await api.createMediaDownloadUrl(taskId, meta.objectId);
      const res = await fetch(dl.data.downloadUrl);
      if (!res.ok) throw new Error('Could not download attachment');
      const ciphertext = new Uint8Array(await res.arrayBuffer());
      const plaintext = await CryptoService.decryptBytes(ciphertext, meta.mediaIv, key);
      await TaskPhotoStore.save(account, taskId, meta.mediaIv, meta.mediaIv, ciphertext).catch(() => {});
      return plaintext;
    })().finally(() => {
      inFlightDownloads.delete(dlKey);
    });
    inFlightDownloads.set(dlKey, promise);
  }
  return promise;
}

export async function loadChatImageUri(
  account: number | null,
  taskId: string,
  meta: FileAttachmentMeta,
): Promise<string> {
  const key = memoryKey(account, taskId, meta.mediaIv);
  const cached = getCachedChatImageUri(account, taskId, meta.mediaIv);
  if (cached) return cached;
  const bytes = await readOrDownloadDecryptedBytes(account, taskId, meta);
  const uri = dataUriFromBytes(bytes, meta.mimeType);
  rememberMemoryImage(key, uri);
  return uri;
}

export async function openChatDocument(
  account: number | null,
  taskId: string,
  meta: FileAttachmentMeta,
): Promise<void> {
  const bytes = await readOrDownloadDecryptedBytes(account, taskId, meta);
  if (Platform.OS === 'web') {
    throw new Error('Document preview is available on mobile.');
  }
  if (!FileSystem.cacheDirectory) {
    throw new Error('Temporary storage unavailable.');
  }
  const safeName = sanitizeFileName(meta.fileName);
  const targetUri = `${FileSystem.cacheDirectory}tmpdoc_${meta.mediaIv.slice(0, 8)}_${safeName}`;
  await FileSystem.writeAsStringAsync(targetUri, fromByteArray(bytes), {
    encoding: FileSystem.EncodingType.Base64,
  });

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('No app available to open this document.');
  }
  await Sharing.shareAsync(targetUri, {
    mimeType: meta.mimeType || 'application/octet-stream',
    dialogTitle: meta.fileName,
  });
}
