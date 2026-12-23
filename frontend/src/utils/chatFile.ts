import type { ReplyQuote } from './chatReply';

export const FILE_PREFIX = 'remindd-file-v1:';
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024; // 20 MB

export interface FileAttachmentMeta {
  storage: 'r2';
  objectId: string;
  mediaIv: string;
  fileName: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'document';
  replyTo?: ReplyQuote;
}

export function encodeFileAttachment(meta: FileAttachmentMeta): string {
  return FILE_PREFIX + JSON.stringify(meta);
}

export function decodeFileAttachment(plaintext: string): FileAttachmentMeta | null {
  if (!plaintext || !plaintext.startsWith(FILE_PREFIX)) return null;
  try {
    const parsed = JSON.parse(plaintext.slice(FILE_PREFIX.length)) as Partial<FileAttachmentMeta>;
    if (
      parsed.storage !== 'r2' ||
      typeof parsed.objectId !== 'string' || !parsed.objectId ||
      typeof parsed.mediaIv !== 'string' || !/^[a-f0-9]{24}$/i.test(parsed.mediaIv) ||
      typeof parsed.fileName !== 'string' || !parsed.fileName ||
      typeof parsed.mimeType !== 'string' ||
      (parsed.kind !== 'image' && parsed.kind !== 'document')
    ) {
      return null;
    }
    return {
      storage: 'r2',
      objectId: parsed.objectId,
      mediaIv: parsed.mediaIv,
      fileName: parsed.fileName,
      mimeType: parsed.mimeType,
      size: typeof parsed.size === 'number' ? parsed.size : 0,
      kind: parsed.kind,
      replyTo: parsed.replyTo,
    };
  } catch {
    return null;
  }
}
