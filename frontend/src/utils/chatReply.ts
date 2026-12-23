import type { ChatMessage } from '../components/chat/ChatBubble';

export type ReplyQuote = {
  id: string;
  senderId: string;
  type: 'text' | 'voice' | 'image';
  preview: string;
};

function excerpt(text: string) {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  return chars.length > 120 ? chars.slice(0, 119).join('') + '…' : chars.join('');
}

export function quoteMessage(message: ChatMessage, userId: number): ReplyQuote | undefined {
  if (message.type === 'system' || !message.id) return;
  const attachment = message.attachment;
  const preview = attachment
    ? attachment.kind === 'image' ? 'Photo' : excerpt(attachment.fileName) || 'Document'
    : message.type === 'voice' ? 'Voice message'
    : message.type === 'image' ? 'Photo'
    : excerpt(message.content || '') || 'Message';
  return { id: message.id, senderId: message.isMe ? String(userId) : message.senderId,
    type: attachment ? (attachment.kind === 'image' ? 'image' : 'text') : message.type, preview };
}

// Keep the reference and excerpt inside the existing encrypted message.
const prefix = 'remindd-reply-v1:';
export function encodeReply(text: string, replyTo?: ReplyQuote) {
  return replyTo || text.startsWith(prefix) ? prefix + JSON.stringify({ text, replyTo }) : text;
}

export function decodeReply(type: string, plaintext: string): { content: string; replyTo?: ReplyQuote } {
  const voice = type === 'voice';
  if (voice ? !plaintext.startsWith('{') : type !== 'text' || !plaintext.startsWith(prefix)) {
    return { content: plaintext };
  }
  try {
    const data = JSON.parse(voice ? plaintext : plaintext.slice(prefix.length));
    if (!voice && typeof data.text !== 'string') return { content: plaintext };
    const content = voice ? plaintext : data.text;
    const q = data.replyTo;
    if (!q || typeof q.id !== 'string' || !q.id || q.id.length > 64 ||
        typeof q.senderId !== 'string' || q.senderId.length > 64 ||
        !['text', 'voice', 'image'].includes(q.type) || typeof q.preview !== 'string') return { content };
    return { content, replyTo: { id: q.id, senderId: q.senderId, type: q.type, preview: excerpt(q.preview) } };
  } catch {
    return { content: plaintext };
  }
}
