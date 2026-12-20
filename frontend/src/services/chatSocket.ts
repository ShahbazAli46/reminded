import { api } from './apiClient';
import { CryptoService } from './cryptoService';
import type { ChatMessage } from '../components/chat/ChatBubble';

type ChatSocketEvent =
  | { type: 'chat:ready'; taskId: string }
  | { type: 'chat:message'; data: Record<string, any> }
  | { type: 'typing:start' | 'typing:stop'; userId: number }
  | { type: 'chat:error'; error: string };

interface ChatSocketCallbacks {
  onMessage: (message: ChatMessage) => void;
  onTyping: (typing: boolean) => void;
}

async function toChatMessage(row: Record<string, any>, currentUserId?: number, taskKey?: Uint8Array): Promise<ChatMessage> {
  const senderId = String(row.sender_id ?? row.senderId ?? '');
  const senderName = row.sender_name || row.senderName || 'Contact';
  const createdAt = row.created_at ? new Date(row.created_at) : new Date();
  let content = row.encrypted_content || row.encryptedContent;
  if (row.content_iv && taskKey) {
    try {
      content = await CryptoService.decryptText(content, row.content_iv, taskKey);
    } catch {
      content = 'Encrypted message unavailable on this device';
    }
  } else if (row.message_type === 'text' || row.messageType === 'text') {
    content = 'Encrypted message unavailable on this device';
  }

  return {
    id: String(row.id),
    senderId,
    senderInitials: senderName.split(/\s+/).map((part: string) => part[0]).join('').slice(0, 2).toUpperCase(),
    isMe: Number(senderId) === Number(currentUserId),
    type: row.message_type || row.messageType || 'text',
    content,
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

    socket.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data) as ChatSocketEvent;
        if (message.type === 'chat:message') {
          void toChatMessage(message.data, this.currentUserId, this.taskKey)
            .then((chatMessage) => this.callbacks.onMessage(chatMessage));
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
