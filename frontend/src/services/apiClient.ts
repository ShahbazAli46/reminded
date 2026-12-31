import axios, { type AxiosInstance } from 'axios';
import { Platform } from 'react-native';
import * as fzstd from 'fzstd';

const ENV_API_URL = process.env.EXPO_PUBLIC_API_URL?.trim();
const IS_DEV = typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production';

function resolveDefaultApiUrl(): string {
  if (ENV_API_URL) {
    if (!IS_DEV && !ENV_API_URL.startsWith('https://')) {
      throw new Error('EXPO_PUBLIC_API_URL must use https:// in production builds');
    }
    return ENV_API_URL.replace(/\/+$/, '');
  }
  if (!IS_DEV) {
    throw new Error('EXPO_PUBLIC_API_URL must be configured with an https:// URL in production builds');
  }
  // In development: adb reverse forwards 127.0.0.1:5001 to the Mac host
  return Platform.select({
    android: 'http://127.0.0.1:5001/api',
    ios: 'http://127.0.0.1:5001/api',
    web: 'http://127.0.0.1:5001/api',
    default: 'http://127.0.0.1:5001/api',
  })!;
}

export const DEFAULT_API_URL = resolveDefaultApiUrl();

/**
 * ============================================================================
 * 📱 CENTRAL FRONTEND API CLIENT & RESPONSE GATEWAY
 * ============================================================================
 * 
 * This class is the single central gateway in the frontend for all HTTP API calls.
 * All UI screens and components call methods on the exported `api` singleton.
 * 
 * Features:
 * - Central request interceptor: Automatically injects Auth token & Accept-Encoding headers (zstd, gzip).
 * - Central response interceptor: Handles zstd decompression, telemetry, and unified error parsing.
 * - Clean methods mapped to every backend route.
 */
class ApiClient {
  private client: AxiosInstance;
  private token: string | null = null;

  constructor() {
    this.client = axios.create({
      baseURL: DEFAULT_API_URL,
      timeout: 12000,
      headers: {
        'Content-Type': 'application/json',
        'Accept-Encoding': 'zstd, gzip, deflate',
      },
    });

    // Request Interceptor (Gateway Out)
    this.client.interceptors.request.use(
      (config) => {
        if (this.token) {
          config.headers['Authorization'] = `Bearer ${this.token}`;
        }
        return config;
      },
      (error) => Promise.reject(error),
      // Bind credentials when the request is created, before an account switch
      // can change the singleton's token while Axios processes its interceptors.
      { synchronous: true }
    );

    // Response Interceptor (Gateway In)
    this.client.interceptors.response.use(
      (response) => {
        // Handle zstd compressed payload if binary/raw string is returned
        const contentEncoding = response.headers?.['content-encoding'];
        if (contentEncoding === 'zstd' && response.data) {
          try {
            if (response.data instanceof Uint8Array) {
              const decompressed = fzstd.decompress(response.data);
              response.data = JSON.parse(new TextDecoder().decode(decompressed));
            } else if (typeof response.data === 'string' && response.data.startsWith('{')) {
              // Already parsed text JSON
              response.data = JSON.parse(response.data);
            }
          } catch (err) {
            console.warn('Frontend zstd decompression warning:', err);
          }
        }
        return response;
      },
      (error) => {
        // Centralized error normalization
        const serverError = error.response?.data?.error || error.response?.data?.message;
        const status = error.response?.status;
        const normalizedMessage = serverError || error.message || 'Network request failed';

        const customError = new Error(normalizedMessage);
        (customError as any).status = status;
        (customError as any).data = error.response?.data;
        return Promise.reject(customError);
      }
    );
  }

  setToken(token: string | null) {
    this.token = token;
  }

  getToken(): string | null {
    return this.token;
  }

  getBaseUrl(): string {
    return this.client.defaults.baseURL || DEFAULT_API_URL;
  }

  getBaseOrigin(): string {
    return this.getBaseUrl().replace(/\/api\/?$/, '').replace(/\/+$/, '');
  }

  setBaseUrl(url: string) {
    if (!IS_DEV && !url.startsWith('https://')) {
      throw new Error('API base URL must use https:// in production builds');
    }
    this.client.defaults.baseURL = url;
  }

  // App Control & Remote Configuration
  async checkAppControl(platform: 'ios' | 'android' | 'web', version: string) {
    const response = await this.client.get('/v1/app-control', {
      params: { platform, version },
    });
    return response.data;
  }

  // Auth: Send OTP
  async sendOtp(phoneNumber: string, idempotencyKey?: string) {
    const response = await this.client.post(
      '/v1/auth/send-otp',
      { phoneNumber },
      idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : undefined
    );
    return response.data;
  }

  // Auth: Verify OTP
  async verifyOtp(params: {
    phoneNumber: string;
    otpCode: string;
    otpSessionId?: string;
    publicKey: string;
    platform?: 'ios' | 'android' | 'web';
    fcmToken?: string;
  }) {
    const response = await this.client.post('/v1/auth/verify-otp', params);
    if (response.data?.success && response.data?.data?.token) {
      this.setToken(response.data.data.token);
    }
    return response.data;
  }

  // Auth: Update Profile
  async updateProfile(params: { name?: string; avatarUrl?: string; avatarUploadProof?: string }) {
    const response = await this.client.post('/v1/auth/profile', params);
    return response.data;
  }

  // Auth: Profile Avatar Upload & Removal
  async createAvatarUploadUrl(size: number, contentType: string) {
    const response = await this.client.post('/v1/auth/avatar/upload-url', { size, contentType });
    return response.data;
  }

  async uploadAvatarToPresignedUrl(uploadUrl: string, body: Blob, contentType: string) {
    const response = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body,
    });
    if (!response.ok) {
      throw new Error(`Avatar upload failed (${response.status})`);
    }
  }

  async deleteAvatar() {
    const response = await this.client.delete('/v1/auth/avatar');
    return response.data;
  }

  // Auth: Get Current Profile
  async getMe() {
    const response = await this.client.get('/v1/auth/me');
    return response.data;
  }

  // Check if contact phone number is registered & get public key
  async checkNumber(phoneNumber: string) {
    const response = await this.client.post('/v1/auth/check-number', { phoneNumber });
    return response.data;
  }

  // Batch check contact phone numbers
  async checkNumbers(phoneNumbers: string[]) {
    const response = await this.client.post('/v1/auth/check-numbers', { phoneNumbers });
    return response.data;
  }

  // Device & Push Notifications: Register FCM token
  async registerFcmToken(fcmToken: string, platform?: 'ios' | 'android' | 'web') {
    const response = await this.client.post('/v1/auth/fcm-token', { fcmToken, platform });
    return response.data;
  }

  // Device & Push Notifications: Unregister FCM token on logout
  async unregisterFcmToken(fcmToken?: string) {
    const response = await this.client.delete('/v1/auth/fcm-token', { data: { fcmToken } });
    return response.data;
  }

  // Auth: Delete Account
  async deleteAccount() {
    const response = await this.client.delete('/v1/auth/account');
    return response.data;
  }

  // Push Notification: Dispatch test notification
  async sendTestNotification(params?: { title?: string; body?: string; data?: Record<string, any> }) {
    const response = await this.client.post('/v1/auth/test-notification', params || {});
    return response.data;
  }

  // Tasks: Create Task (encrypted content and per-user key envelopes)
  async createTask(data: {
    id?: string;
    assigneePhone?: string;
    assigneeName?: string;
    encryptedTaskKeyForCreator?: string;
    encryptedTaskKeyForAssignee?: string | null;
    encryptedPayload?: string;
    payloadIv?: string;
    priority?: 'low' | 'medium' | 'high' | 'urgent';
    dueAt?: string;
    dueDateText?: string;
    remindBefore?: string[];
    repeatPattern?: 'none' | 'daily' | 'weekly' | 'monthly';
    mediaObjectIds?: string[];
    mediaUploadProofs?: Record<string, string>;
  }) {
    const response = await this.client.post('/v1/tasks', data);
    return response.data;
  }

  // Tasks: List Tasks with Segmented Control & Filters
  async getTasks(params?: {
    segment?: 'assigned' | 'created';
    filter?: 'all' | 'upcoming' | 'pending' | 'completed';
    limit?: number;
    offset?: number;
  }) {
    const response = await this.client.get('/v1/tasks', { params });
    return response.data;
  }

  // Tasks: Get Task Details + Comments
  async getTaskDetails(taskId: string, includeComments = true) {
    const response = await this.client.get(`/v1/tasks/${encodeURIComponent(taskId)}`, {
      params: includeComments ? undefined : { comments: 'none' },
    });
    return response.data;
  }

  async getTaskComments(taskId: string, after?: string, limit = 50) {
    const response = await this.client.get(`/v1/tasks/${encodeURIComponent(taskId)}/comments`, {
      params: { ...(after ? { after } : {}), limit },
    });
    return response.data;
  }

  async getTaskComment(taskId: string, commentId: string) {
    const response = await this.client.get(`/v1/tasks/${encodeURIComponent(taskId)}/comments/${encodeURIComponent(commentId)}`);
    return response.data;
  }

  // Tasks: Update Status (Lifecycle Handshake)
  async updateTaskStatus(
    taskId: string,
    data: {
      status: 'upcoming' | 'pending' | 'done_pending_confirmation' | 'completed' | 'cancelled';
      systemMessageCiphertext?: string;
      systemMessageIv?: string;
    }
  ) {
    const response = await this.client.patch(`/v1/tasks/${taskId}/status`, data);
    return response.data;
  }

  // Tasks: Edit Task Details (Time/Date/Title)
  async updateTaskFields(
    taskId: string,
    data: {
      encryptedPayload?: string;
      payloadIv?: string;
      dueAt?: string;
      priority?: 'low' | 'medium' | 'high' | 'urgent';
      systemMessageCiphertext?: string;
      systemMessageIv?: string;
    }
  ) {
    const response = await this.client.put(`/v1/tasks/${taskId}`, data);
    return response.data;
  }

  async deleteTask(taskId: string, mediaObjectIds: string[] = []) {
    const response = await this.client.delete(`/v1/tasks/${encodeURIComponent(taskId)}`, {
      data: { mediaObjectIds },
    });
    return response.data;
  }

  // Tasks: Mark Read / Opened (3 ticks / opened)
  async markTaskRead(taskId: string) {
    const response = await this.client.patch(`/v1/tasks/${taskId}/read`);
    return response.data;
  }

  // Tasks: Acknowledge Delivery (2 ticks)
  async ackTaskDelivered(taskId: string) {
    const response = await this.client.post(`/v1/tasks/${taskId}/delivery-ack`);
    return response.data;
  }

  // Tasks: Acknowledge Alarm Notification at Due Time (3 ticks)
  async ackTaskNotified(taskId: string) {
    const response = await this.client.post(`/v1/tasks/${taskId}/notified-ack`);
    return response.data;
  }

  async ackCommentDelivered(taskId: string, commentId: string) {
    const response = await this.client.post(
      `/v1/tasks/${encodeURIComponent(taskId)}/comments/${encodeURIComponent(commentId)}/delivery-ack`
    );
    return response.data;
  }

  // Comments: Post Comment in Task Thread
  async postComment(
    taskId: string,
    data: {
      id?: string;
      messageType?: 'text' | 'voice' | 'image' | 'system';
      encryptedContent: string;
      contentIv: string;
      voiceDurationSeconds?: number | null;
      mediaObjectId?: string;
      mediaUploadProof?: string;
    }
  ) {
    const response = await this.client.post(`/v1/tasks/${taskId}/comments`, data);
    return response.data;
  }

  // Contacts: Pending First-Contact Requests
  async getContactRequests() {
    const response = await this.client.get('/v1/contacts/requests');
    return response.data;
  }

  // Contacts: Respond (Accept / Decline / Block / Mute)
  async respondContactRequest(senderId: number, action: 'accept' | 'decline' | 'block' | 'mute') {
    const response = await this.client.post('/v1/contacts/respond', { senderId, action });
    return response.data;
  }

  // Contacts: Blocked Users List & Unblock
  async getBlockedContacts() {
    const response = await this.client.get('/v1/contacts/blocked');
    return response.data;
  }

  async unblockContact(targetUserId: number) {
    const response = await this.client.post('/v1/contacts/unblock', { targetUserId });
    return response.data;
  }

  // Sync: Delta Synchronization
  async getDeltaSync(cursor: string = '0', limit = 100) {
    const response = await this.client.get('/v1/sync', { params: { cursor, limit } });
    return response.data;
  }

  // Media: create a private R2 upload URL for already-encrypted bytes.
  async createMediaUploadUrl(taskId: string | undefined, size: number, contentType = 'application/octet-stream') {
    const response = await this.client.post('/v1/media/upload-url', {
      ...(taskId ? { taskId } : {}),
      size,
      contentType,
    });
    return response.data;
  }

  async uploadEncryptedMedia(uploadUrl: string, bytes: Uint8Array, contentType = 'application/octet-stream') {
    const response = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: bytes as any,
    });
    if (!response.ok) throw new Error(`Encrypted media upload failed (${response.status})`);
  }

  async createMediaDownloadUrl(taskId: string, objectId: string) {
    const response = await this.client.get(`/v1/media/${encodeURIComponent(objectId)}/download-url`, {
      params: { taskId },
    });
    return response.data;
  }

  async deleteMedia(taskId: string, objectId: string) {
    const response = await this.client.delete(`/v1/media/${encodeURIComponent(objectId)}`, { params: { taskId } });
    return response.data;
  }
}

export const api = new ApiClient();
