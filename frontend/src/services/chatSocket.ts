import { api } from './apiClient';
import { cacheVoiceReply } from './voiceReply';
import { CryptoService } from './cryptoService';
import type { ChatMessage } from '../components/chat/ChatBubble';
import { fromByteArray } from 'base64-js';
import { decodeReply } from '../utils/chatReply';
import { decodeFileAttachment } from '../utils/chatFile';

type ChatSocketEvent =
  | { type: 'chat:ready'; taskId: string }
  | { type: 'chat:delivered'; taskId: string; commentId: string }
  | { type: 'chat:notify'; taskId: string; commentId: string; recipientId: string }
  | { type: 'chat:message'; data: Record<string, any> }
  | { type: 'typing:start' | 'typing:stop'; userId: number }
  | { type: 'chat:error'; error: string };

interface ChatSocketCallbacks {
  onMessage: (message: ChatMessage) => Promise<void>;
  onDelivered: (commentId: string) => Promise<void>;
  onNotify: (event: Extract<ChatSocketEvent, { type: 'chat:notify' }>) => Promise<void>;
  onTyping: (typing: boolean) => void;
}

export async function toChatMessage(row: Record<string, any>, currentUserId?: number, taskKey?: Uint8Array): Promise<ChatMessage> {
  const senderId = String(row.sender_id ?? row.senderId ?? '');
  const senderName = row.sender_name || row.senderName || 'Contact';
  const createdAt = row.created_at ? new Date(row.created_at) : new Date();
  const ciphertext = row.encrypted_content || row.encryptedContent;
  if (!taskKey || !row.content_iv || !ciphertext) throw new Error('Missing encrypted chat content');
  const plaintext = await CryptoService.decryptText(ciphertext, row.content_iv, taskKey);
  const decoded = decodeReply(row.message_type || row.messageType || 'text', plaintext);
  let content = decoded.content;
  const fileMeta = decodeFileAttachment(plaintext);
  const replyTo = fileMeta?.replyTo ?? decoded.replyTo;
  if ((row.message_type || row.messageType) === 'voice' && plaintext.startsWith('{')) {
    const metadata = JSON.parse(plaintext);
    if (metadata.storage === 'r2' && metadata.objectId && metadata.mediaIv) {
      const response = await api.createMediaDownloadUrl(row.task_id || row.taskId, metadata.objectId);
      const download = await fetch(response.data.downloadUrl);
      if (!download.ok) throw new Error('Could not download voice media');
      const audio = await CryptoService.decryptBytes(new Uint8Array(await download.arrayBuffer()), metadata.mediaIv, taskKey);
      content = `data:audio/${metadata.format === 'webm' ? 'webm' : 'mp4'};base64,${fromByteArray(audio)}`;
    } else {
      content = await cacheVoiceReply(row.task_id || row.taskId, ciphertext, row.content_iv, plaintext);
    }
  }

  return {
    id: String(row.id),
    replyTo,
    attachment: fileMeta ?? undefined,
    createdAt: Number.isFinite(createdAt.getTime()) ? createdAt.toISOString() : undefined,
    senderId,
    senderInitials: senderName.split(/\s+/).map((part: string) => part[0]).join('').slice(0, 2).toUpperCase(),
    isMe: Number(senderId) === Number(currentUserId),
    type: row.is_system ? 'system' : row.message_type || row.messageType || 'text',
    content: fileMeta ? fileMeta.fileName : content,
    voiceDuration: row.voice_duration_seconds ? `${row.voice_duration_seconds}s` : undefined,
    timestamp: createdAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    status: row.read_state === 'opened' ? 'read' : row.read_state === 'delivered' ? 'delivered' : 'sent',
  };
}

export class ChatSocket {
  private static readonly TYPING_THROTTLE_MS = 3000;
  private static readonly TYPING_AUTO_HIDE_MS = 4000;

  private socket: WebSocket | null = null;
  private lastTypingSentAt = 0;
  private isCurrentlyTyping = false;
  private remoteTypingTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closedByUser = false;
  private readonly callbacks: ChatSocketCallbacks;
  private readonly taskId: string;
  private readonly currentUserId?: number;
  private readonly taskKey?: Uint8Array;

  constructor(taskId: string, currentUserId: number | undefined, taskKey: Uint8Array | undefined, callbacks: ChatSocketCallbacks) {
    this.taskId = taskId;
    this.currentUserId = currentUserId;
    this.taskKey = taskKey;
    this.callbacks = callbacks;
  }

  connect() {
    this.closedByUser = false;
    const baseUrl = api.getBaseUrl().replace(/\/api\/?$/, '');
    const url = `${baseUrl.replace(/^http/, 'ws')}/ws/chat/${encodeURIComponent(this.taskId)}`;
    const isDev = typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production';
    if (!isDev && !url.startsWith('wss://')) {
      throw new Error('ChatSocket must use wss:// in production builds');
    }
    const token = api.getToken();

    // React Native accepts the headers option; browsers ignore it and should use
    // the normal authenticated API fallback until a browser-specific handshake is added.
    const WebSocketConstructor = WebSocket as any;
    const socket: WebSocket = token
      ? new WebSocketConstructor(url, undefined, { headers: { Authorization: `Bearer ${token}` } })
      : new WebSocketConstructor(url);
    this.socket = socket;

    // A receipt can arrive while the sender's echo is still being decrypted.
    let events = Promise.resolve();
    socket.onmessage = (event) => {
      if (socket !== this.socket) return;
      try {
        const message = JSON.parse(event.data) as ChatSocketEvent;
        if (message.type === 'chat:message') {
          events = events.then(async () => {
            const chatMessage = await toChatMessage(message.data, this.currentUserId, this.taskKey);
            if (api.getToken() === token) await this.callbacks.onMessage(chatMessage);
          }).catch(error => console.warn('Could not save chat message', error));
        } else if (message.type === 'chat:notify' && message.taskId === this.taskId && message.commentId
          && message.recipientId === String(this.currentUserId)) {
          // Wait for the preceding message to be saved before presenting its alert.
          events = events.then(async () => {
            if (api.getToken() === token) await this.callbacks.onNotify(message);
          }).catch(error => console.warn('Could not display chat notification', error));
        } else if (message.type === 'chat:delivered' && message.taskId === this.taskId && message.commentId) {
          events = events.then(async () => {
            if (api.getToken() === token) await this.callbacks.onDelivered(message.commentId);
          }).catch(error => console.warn('Could not save delivery receipt', error));
        } else if (message.type === 'typing:start' || message.type === 'typing:stop') {
          if (Number(message.userId) !== Number(this.currentUserId)) {
            if (this.remoteTypingTimer) {
              clearTimeout(this.remoteTypingTimer);
              this.remoteTypingTimer = null;
            }
            if (message.type === 'typing:start') {
              this.callbacks.onTyping(true);
              this.remoteTypingTimer = setTimeout(() => {
                this.remoteTypingTimer = null;
                this.callbacks.onTyping(false);
              }, ChatSocket.TYPING_AUTO_HIDE_MS);
            } else {
              this.callbacks.onTyping(false);
            }
          }
        }
      } catch (error) {
        console.warn('Invalid chat WebSocket event', error);
      }
    };

    socket.onclose = () => {
      this.socket = null;
      if (!this.closedByUser) {
        this.reconnectTimer = setTimeout(() => this.connect(), 2000);
      }
    };

    socket.onerror = () => {
      // onclose performs the reconnect; keep the error handler to avoid noisy native logs.
    };
  }

  sendMessage(payload: {
    id?: string;
    messageType?: 'text' | 'voice' | 'image' | 'system';
    encryptedContent: string;
    contentIv: string;
    voiceDurationSeconds?: number | null;
  }): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify({ type: 'chat:send', payload }));
    return true;
  }

  setTyping(typing: boolean) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    if (typing) {
      const now = Date.now();
      if (!this.isCurrentlyTyping || now - this.lastTypingSentAt >= ChatSocket.TYPING_THROTTLE_MS) {
        this.isCurrentlyTyping = true;
        this.lastTypingSentAt = now;
        this.socket.send(JSON.stringify({ type: 'typing:start' }));
      }
    } else if (this.isCurrentlyTyping) {
      this.isCurrentlyTyping = false;
      this.lastTypingSentAt = 0;
      this.socket.send(JSON.stringify({ type: 'typing:stop' }));
    }
  }

  close() {
    this.closedByUser = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.remoteTypingTimer) clearTimeout(this.remoteTypingTimer);
    this.reconnectTimer = null;
    this.remoteTypingTimer = null;
    this.isCurrentlyTyping = false;
    this.lastTypingSentAt = 0;
    this.socket?.close();
    this.socket = null;
  }
}
