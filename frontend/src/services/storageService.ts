import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { TaskItem } from '../components/tasks/TaskRowCard';
import type { ChatMessage } from '../components/chat/ChatBubble';
import type { ReminderRequest } from '../store/useAppStore';
import { TaskPhotoStore } from './taskPhotoStore';
import { cleanupTempDecryptedFiles } from './tempFileCleanup';
import { LocalDatabase } from './localDatabase';
import { taskEvents } from '../utils/activity';
import type { SyncPage, PreparedChange, LocalSyncState, PendingMutation } from './syncTypes';

const SESSION_STORAGE_KEY = 'remindd_user_session_v1';
const LOCAL_TASKS_STORAGE_KEY = 'remindd_local_tasks_db_v1';
const SCHEDULED_REMINDERS_KEY = 'remindd_scheduled_reminders_v1';
const PENDING_ACKS_STORAGE_KEY = 'remindd_pending_acks_v1';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface StoredSession {
  authToken: string | null;
  phoneNumber: string;
  profileName: string;
  profilePhoto?: string | null;
  currentUser: any | null;
  notificationsEnabled: boolean;
  themePreference?: ThemePreference;
  defaultRemindBefore?: string;
  fcmToken?: string | null;
  lastSyncedFcmToken?: string | null;
}

function removePhoto(account: number | null, task?: TaskItem) {
  if (task?.attachmentIv) return TaskPhotoStore.remove(account, task.id, task.attachmentIv).catch(() => {});
}

const memoryFallback: Record<string, string> = {};

const universalStorage = {
  getItem: async (k: string): Promise<string | null> => {
    try {
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined' && window.localStorage) {
          return window.localStorage.getItem(k);
        }
      } else {
        // Native platforms: use SecureStore for small items or memoryFallback
        try {
          return await SecureStore.getItemAsync(k);
        } catch {
          return memoryFallback[k] || null;
        }
      }
    } catch {}
    return memoryFallback[k] || null;
  },
  setItem: async (k: string, v: string): Promise<void> => {
    try {
      memoryFallback[k] = v;
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(k, v);
          return;
        }
      } else {
        try {
          await SecureStore.setItemAsync(k, v);
        } catch (err) {
          // If SecureStore hits size quota on native Android, fallback to in-memory/fallback
          memoryFallback[k] = v;
        }
      }
    } catch {}
  },
  removeItem: async (k: string): Promise<void> => {
    try {
      delete memoryFallback[k];
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.removeItem(k);
          return;
        }
      } else {
        try {
          await SecureStore.deleteItemAsync(k);
        } catch {}
      }
    } catch {}
  },
};

let activeUserId: number | null = null;
let accountGeneration = 0;
const scoped = (key: string) => `user:${activeUserId ?? 'guest'}:${key}`;
const SYNC_STATE_KEY = 'sync_state_v2';
const CHAT_KEY = 'chat_messages_v2';
const CHAT_CURSORS_KEY = 'chat_cursors_v1';
const COMMENT_ACKS_KEY = 'pending_comment_acks_v1';
type CommentAck = { taskId: string; commentId: string };

function sortThread(thread: ChatMessage[]) {
  thread.sort((a, b) => {
    const ta = a.createdAt ? Date.parse(a.createdAt) : NaN;
    const tb = b.createdAt ? Date.parse(b.createdAt) : NaN;
    const hasA = Number.isFinite(ta);
    const hasB = Number.isFinite(tb);
    if (hasA && hasB && ta !== tb) return ta - tb;
    if (hasA !== hasB) return hasA ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
}

function mergeComment(thread: ChatMessage[], message: ChatMessage, taskId: string, pending: CommentAck[]) {
  const index = thread.findIndex(item => item.id === message.id);
  const previous = thread[index];
  // A late socket echo or an older sync page must never undo a receipt.
  if (previous?.status === 'read' || (previous?.status === 'delivered' && message.status === 'sent')) {
    message = { ...message, status: previous.status };
  }
  if (index < 0) thread.push(message);
  else thread[index] = message;
  sortThread(thread);
  if (!message.isMe && message.type !== 'system' && Number(message.senderId) > 0 &&
      message.status === 'sent' && !pending.some(item => item.commentId === message.id)) {
    pending.push({ taskId, commentId: message.id });
  }
}

const REQUESTS_KEY = 'requests_v2';
const OUTBOX_KEY = 'mutations_v2';
const parse = <T>(value: string | null, fallback: T): T => value === null ? fallback : JSON.parse(value);

export const StorageService = {
  getAccountGeneration() { return accountGeneration; },
  isActiveUser(userId: number) { return activeUserId === userId; },
  async activateUser(userId: number | null): Promise<void> {
    if (activeUserId !== userId) accountGeneration++;
    activeUserId = userId;
    if (userId === null) return;
    // Older clients stored full timestamps only in the local sync snapshot.
    const migrated = scoped('activity_dates_v1');
    const tasksKey = scoped(LOCAL_TASKS_STORAGE_KEY), chatsKey = scoped(CHAT_KEY), syncKey = scoped(SYNC_STATE_KEY);
    if (!await LocalDatabase.getItem(migrated) && activeUserId === userId) {
      await LocalDatabase.update([tasksKey, chatsKey, syncKey], values => {
        const snapshot = parse<LocalSyncState>(values[syncKey], { cursor: '0', rawTasks: {} });
        const tasks = parse<TaskItem[]>(values[tasksKey], []);
        const chats = parse<Record<string, ChatMessage[]>>(values[chatsKey], {});
        for (const task of tasks) {
          const row = snapshot.rawTasks[task.id];
          task.createdAt ??= row?.created_at;
          task.updatedAt ??= row?.updated_at;
          task.activityHistory ??= taskEvents(undefined, task, task.id);
        }
        for (const thread of Object.values(chats)) {
          for (const message of thread) message.createdAt ??= snapshot.rawComments?.[message.id]?.created_at;
        }
        return { values: { [migrated]: '1', ...(values[tasksKey] ? { [tasksKey]: JSON.stringify(tasks) } : {}),
          ...(values[chatsKey] ? { [chatsKey]: JSON.stringify(chats) } : {}) }, result: undefined };
      });
    }
    if (activeUserId !== userId) return;
    // Import the old task cache once, only for the account that owned its session.
    const session = await this.loadSession();
    if (activeUserId !== userId || session?.authToken?.startsWith('dev_mock_') || Number(session?.currentUser?.id) !== userId) return;
    const key = scoped(LOCAL_TASKS_STORAGE_KEY);
    if (await LocalDatabase.getItem(key) !== null) return;
    const legacy = await universalStorage.getItem(LOCAL_TASKS_STORAGE_KEY);
    if (legacy && activeUserId === userId) await LocalDatabase.setItem(key, legacy);
  },
  async loadSyncState(userId: number): Promise<LocalSyncState> {
    if (activeUserId !== userId) throw new Error('Sync account changed');
    const state = await LocalDatabase.getItem(scoped(SYNC_STATE_KEY));
    return parse(state, { cursor: '0', rawTasks: {} });
  },
  async saveChatUpdate(taskId: string, update: ChatMessage | string) {
    const generation = accountGeneration;
    const key = scoped(CHAT_KEY), ackKey = scoped(COMMENT_ACKS_KEY);
    return LocalDatabase.update([key, ackKey], values => {
      if (!activeUserId || generation !== accountGeneration) throw new Error('Chat account changed');
      const chats = parse<Record<string, ChatMessage[]>>(values[key], {});
      const pending = parse<CommentAck[]>(values[ackKey], []);
      const thread = chats[taskId] ||= [];
      if (typeof update === 'string') {
        const message = thread.find(item => item.isMe && item.id === update);
        if (message?.status === 'sent') message.status = 'delivered';
      } else {
        mergeComment(thread, update, taskId, pending);
      }
      return { values: { [key]: JSON.stringify(chats), [ackKey]: JSON.stringify(pending) }, result: thread };
    });
  },
  async loadChatCursor(taskId: string): Promise<string | undefined> {
    const cursors = parse<Record<string, string>>(await LocalDatabase.getItem(scoped(CHAT_CURSORS_KEY)), {});
    return cursors[taskId];
  },
  async mergeChatPage(taskId: string, messages: ChatMessage[], cursor: string): Promise<ChatMessage[]> {
    const generation = accountGeneration;
    const key = scoped(CHAT_KEY), cursorKey = scoped(CHAT_CURSORS_KEY), ackKey = scoped(COMMENT_ACKS_KEY);
    return LocalDatabase.update([key, cursorKey, ackKey], values => {
      if (!activeUserId || generation !== accountGeneration) throw new Error('Chat account changed');
      const chats = parse<Record<string, ChatMessage[]>>(values[key], {});
      const pending = parse<CommentAck[]>(values[ackKey], []);
      const thread = chats[taskId] ||= [];
      for (const message of messages) mergeComment(thread, message, taskId, pending);
      const cursors = parse<Record<string, string>>(values[cursorKey], {});
      if (cursor) cursors[taskId] = cursor;
      return {
        values: { [key]: JSON.stringify(chats), [cursorKey]: JSON.stringify(cursors), [ackKey]: JSON.stringify(pending) },
        result: thread,
      };
    });
  },
  async loadCommentAcks() {
    return parse<CommentAck[]>(await LocalDatabase.getItem(scoped(COMMENT_ACKS_KEY)), []);
  },
  async finishCommentAck(taskId: string, commentId: string) {
    const key = scoped(CHAT_KEY), ackKey = scoped(COMMENT_ACKS_KEY);
    await LocalDatabase.update([key, ackKey], values => {
      const chats = parse<Record<string, ChatMessage[]>>(values[key], {});
      const message = chats[taskId]?.find(item => !item.isMe && item.id === commentId);
      if (message?.status === 'sent') message.status = 'delivered';
      const pending = parse<CommentAck[]>(values[ackKey], []).filter(item => item.commentId !== commentId);
      return { values: { [key]: JSON.stringify(chats), [ackKey]: JSON.stringify(pending) }, result: undefined };
    });
  },
  async loadLocalChats(): Promise<Record<string, ChatMessage[]>> {
    const chats = parse<Record<string, ChatMessage[]>>(await LocalDatabase.getItem(scoped(CHAT_KEY)), {});
    for (const thread of Object.values(chats)) sortThread(thread);
    return chats;
  },
  async loadLocalRequests(): Promise<ReminderRequest[]> {
    return parse(await LocalDatabase.getItem(scoped(REQUESTS_KEY)), []);
  },
  async loadPendingMutations(): Promise<PendingMutation[]> {
    return parse(await LocalDatabase.getItem(scoped(OUTBOX_KEY)), []);
  },
  async enqueueMutation(mutation: PendingMutation, task?: TaskItem): Promise<void> {
    const outboxKey = scoped(OUTBOX_KEY), taskKey = scoped(LOCAL_TASKS_STORAGE_KEY), requestsKey = scoped(REQUESTS_KEY);
    await LocalDatabase.update([outboxKey, taskKey, requestsKey], (values) => {
      // A new local status supersedes a deferred one for the same reminder.
      const jobs = parse<PendingMutation[]>(values[outboxKey], []).filter(job =>
        !(mutation.kind === 'status' && job.waitingForTask && job.entityId === mutation.entityId));
      if (!jobs.some((job) => job.id === mutation.id)) jobs.push(mutation);
      const writes: Record<string, string> = { [outboxKey]: JSON.stringify(jobs) };
      if (mutation.kind === 'contact') {
        writes[requestsKey] = JSON.stringify(parse<ReminderRequest[]>(values[requestsKey], []).filter((request) => request.id !== mutation.entityId));
      }
      if (task) {
        const tasks = parse<TaskItem[]>(values[taskKey], []);
        const index = tasks.findIndex((item) => item.id === task.id);
        if (index < 0) tasks.unshift(task);
        else tasks[index] = mutation.kind === 'status'
          ? { ...tasks[index], status: task.status, completedAt: task.completedAt } : task;
        writes[taskKey] = JSON.stringify(tasks);
      }
      return { values: writes, result: undefined };
    });
  },
  async removePendingMutation(id: string): Promise<void> {
    const key = scoped(OUTBOX_KEY);
    await LocalDatabase.update([key], (values) => ({
      values: { [key]: JSON.stringify(parse<PendingMutation[]>(values[key], []).filter((job) => job.id !== id)) },
      result: undefined,
    }));
  },
  async deferMissingTaskStatus(id: string): Promise<void> {
    const key = scoped(OUTBOX_KEY);
    await LocalDatabase.update([key], (values) => {
      const jobs = parse<PendingMutation[]>(values[key], []);
      const index = jobs.findIndex(job => job.id === id && job.kind === 'status');
      if (index >= 0) {
        const job = jobs[index];
        // Never replay an older status over a more recent local change.
        if (jobs.slice(index + 1).some(next => next.kind === 'status' && next.entityId === job.entityId)) {
          jobs.splice(index, 1);
        } else {
          job.waitingForTask = true;
          delete job.failed;
          delete job.error;
        }
      }
      return { values: { [key]: JSON.stringify(jobs) }, result: undefined };
    });
  },
  async rejectPendingMutation(id: string, error: string): Promise<void> {
    const key = scoped(OUTBOX_KEY);
    await LocalDatabase.update([key], (values) => ({
      values: { [key]: JSON.stringify(parse<PendingMutation[]>(values[key], []).map((job) =>
        job.id === id ? { ...job, failed: true, error } : job)) }, result: undefined,
    }));
  },
  async applySyncPage(userId: number, expectedCursor: string, page: SyncPage, prepared: PreparedChange[]) {
    const generation = accountGeneration;
    const stateKey = scoped(SYNC_STATE_KEY), taskKey = scoped(LOCAL_TASKS_STORAGE_KEY);
    const chatKey = scoped(CHAT_KEY), requestsKey = scoped(REQUESTS_KEY), ackKey = scoped(COMMENT_ACKS_KEY);
    const outboxKey = scoped(OUTBOX_KEY);
    const removedPhotos: TaskItem[] = [];
    const pageData = await LocalDatabase.update([stateKey, taskKey, chatKey, requestsKey, outboxKey, ackKey], (values) => {
      if (activeUserId !== userId || generation !== accountGeneration) throw new Error('Sync account changed');
      const syncState = parse<LocalSyncState>(values[stateKey], { cursor: '0', rawTasks: {} });
      if (syncState.cursor !== expectedCursor) throw new Error('Sync cursor changed during download');
      const tasks = new Map(parse<TaskItem[]>(values[taskKey], []).map((task) => [task.id, task]));
      const chats = parse<Record<string, ChatMessage[]>>(values[chatKey], {});
      let pending = parse<CommentAck[]>(values[ackKey], []);
      const requests = new Map(parse<ReminderRequest[]>(values[requestsKey], []).map((request) => [request.id, request]));
      const jobs = parse<PendingMutation[]>(values[outboxKey], []);
      const available = new Set<string>();
      for (const change of prepared) {
        if (change.entity === 'task') {
          if (change.operation === 'delete') {
            const previous = tasks.get(change.id);
            if (previous?.attachmentIv) removedPhotos.push(previous);
            available.delete(change.id);
            pending = pending.filter(item => item.taskId !== change.id);
            tasks.delete(change.id); delete syncState.rawTasks[change.id]; delete chats[change.id];
          } else if (change.task) {
            available.add(change.id);
            const current = tasks.get(change.id);
            const pendingStatus = [...jobs].reverse().find((job) => job.entityId === change.id && job.kind === 'status');
            const next = { ...current, ...change.task,
              ...(pendingStatus && current ? { status: current.status, completedAt: current.completedAt } : {}),
            };
            // A local snooze can differ from the last shared schedule.
            next.activityHistory = taskEvents(current, next, change.sequence, Date.now(), {
              previousDueAt: change.raw?.previous_due_at ?? syncState.rawTasks[change.id]?.due_at,
              editedByMe: Number(change.raw?.rescheduled_by) === userId,
            });
            tasks.set(change.id, next);
            if (change.raw) syncState.rawTasks[change.id] = change.raw;
          }
        } else if (change.entity === 'comment' && change.taskId) {
          syncState.rawComments ||= {};
          if (change.operation === 'delete') delete syncState.rawComments[change.id];
          else if (change.raw) syncState.rawComments[change.id] = change.raw;
          const thread = chats[change.taskId] || [];
          if (change.operation === 'delete') {
            chats[change.taskId] = thread.filter(comment => comment.id !== change.id);
            pending = pending.filter(item => item.commentId !== change.id);
          } else if (change.comment) {
            mergeComment(thread, change.comment, change.taskId, pending);
            chats[change.taskId] = thread;
          }
        } else if (change.entity === 'contact') {
          if (change.request && !jobs.some((job) => job.kind === 'contact' && job.entityId === change.id)) requests.set(change.id, change.request);
          else requests.delete(change.id);
          if (change.acceptedTaskIds?.length) {
            for (const taskId of change.acceptedTaskIds) {
              const task = tasks.get(taskId);
              if (!task) continue;
              const at = Date.parse(change.raw?.updated_at || '') || Date.now();
              const history = task.activityHistory || [];
              if (!history.some(event => event.kind === 'accepted' && event.id.endsWith(':' + change.sequence))) {
                task.activityHistory = [...history, { id: 'accepted:' + change.sequence, kind: 'accepted', at }];
                tasks.set(taskId, task);
              }
            }
          }
        }
      }
      syncState.cursor = page.cursor;
      // Resume only when the final change for this task in the page is an upsert.
      let resumedStatuses = false;
      for (const job of jobs) {
        if (job.waitingForTask && available.has(job.entityId)) {
          delete job.waitingForTask;
          resumedStatuses = true;
        }
      }
      const result = { tasks: [...tasks.values()], chatMessages: chats, pendingRequests: [...requests.values()], resumedStatuses };
      return { values: {
        ...(resumedStatuses ? { [outboxKey]: JSON.stringify(jobs) } : {}),
        [stateKey]: JSON.stringify(syncState), [taskKey]: JSON.stringify(result.tasks),
        [chatKey]: JSON.stringify(chats), [ackKey]: JSON.stringify(pending), [requestsKey]: JSON.stringify(result.pendingRequests),
      }, result };
    });
    for (const task of removedPhotos) {
      if (!pageData.tasks.some(item => item.id === task.id && item.attachmentIv === task.attachmentIv)) {
        await removePhoto(userId, task);
      }
    }
    return pageData;
  },
  // ==========================================
  // 1. User Session & Cryptographic Secrets
  // ==========================================
  async saveSession(session: Partial<StoredSession>): Promise<void> {
    try {
      const existing = await this.loadSession();
      const merged: StoredSession = {
        authToken: session.authToken !== undefined ? session.authToken : existing?.authToken || null,
        phoneNumber: session.phoneNumber !== undefined ? session.phoneNumber : existing?.phoneNumber || '',
        profileName: session.profileName !== undefined ? session.profileName : existing?.profileName || '',
        profilePhoto: session.profilePhoto !== undefined ? session.profilePhoto : existing?.profilePhoto ?? null,
        currentUser: session.currentUser !== undefined ? session.currentUser : existing?.currentUser || null,
        notificationsEnabled:
          session.notificationsEnabled !== undefined
            ? session.notificationsEnabled
            : existing?.notificationsEnabled ?? true,
        themePreference:
          session.themePreference !== undefined
            ? session.themePreference
            : existing?.themePreference || 'system',
        defaultRemindBefore:
          session.defaultRemindBefore !== undefined
            ? session.defaultRemindBefore
            : existing?.defaultRemindBefore || '15 min',
        fcmToken: session.fcmToken !== undefined ? session.fcmToken : existing?.fcmToken || null,
        lastSyncedFcmToken:
          session.lastSyncedFcmToken !== undefined
            ? session.lastSyncedFcmToken
            : existing?.lastSyncedFcmToken || null,
      };

      const serialized = JSON.stringify(merged);
      await universalStorage.setItem(SESSION_STORAGE_KEY, serialized);
    } catch (e) {
      console.warn('Could not save user session to storage:', e);
    }
  },

  async loadSession(): Promise<StoredSession | null> {
    try {
      const raw = await universalStorage.getItem(SESSION_STORAGE_KEY);
      if (raw) {
        return JSON.parse(raw) as StoredSession;
      }
    } catch (e) {
      console.warn('Could not load user session from storage:', e);
    }
    return null;
  },

  async clearSession(): Promise<void> {
    try {
      await universalStorage.removeItem(SESSION_STORAGE_KEY);
    } catch (e) {
      console.warn('Could not clear user session:', e);
    }
  },

  // ==========================================
  // 2. Local Database for Assigned & Created Tasks
  // ==========================================
  async saveLocalTasks(tasks: TaskItem[]): Promise<void> {
    await LocalDatabase.setItem(scoped(LOCAL_TASKS_STORAGE_KEY), JSON.stringify(tasks));
  },

  async loadLocalTasks(): Promise<TaskItem[]> {
    try {
      const raw = await LocalDatabase.getItem(scoped(LOCAL_TASKS_STORAGE_KEY));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed as TaskItem[];
        }
      }
    } catch (err) {
      console.warn('[StorageService] Error loading local tasks database:', err);
    }
    return [];
  },

  /**
   * Idempotently insert or update a task record in the local database
   */
  async upsertLocalTask(task: TaskItem): Promise<TaskItem[]> {
    const key = scoped(LOCAL_TASKS_STORAGE_KEY);
    return LocalDatabase.update([key], (values) => {
      const tasks = parse<TaskItem[]>(values[key], []);
      const index = tasks.findIndex((current) => current.id === task.id);
      if (index < 0) tasks.unshift(task);
      else tasks[index] = { ...tasks[index], ...task };
      return { values: { [key]: JSON.stringify(tasks) }, result: tasks };
    });
  },
  async updateLocalTaskDelivery(taskId: string, deliveryStatus: NonNullable<TaskItem['deliveryStatus']>): Promise<TaskItem[]> {
    const key = scoped(LOCAL_TASKS_STORAGE_KEY);
    return LocalDatabase.update([key], (values) => {
      const rank = { sent: 1, delivered: 2, notified: 3, opened: 4 };
      const tasks = parse<TaskItem[]>(values[key], []).map((task) => task.id === taskId &&
        rank[deliveryStatus] > rank[task.deliveryStatus || 'sent'] ? { ...task, deliveryStatus } : task);
      return { values: { [key]: JSON.stringify(tasks) }, result: tasks };
    });
  },
  async removeLocalTask(taskId: string): Promise<void> {
    const taskKey = scoped(LOCAL_TASKS_STORAGE_KEY);
    const stateKey = scoped(SYNC_STATE_KEY);
    const chatKey = scoped(CHAT_KEY), ackKey = scoped(COMMENT_ACKS_KEY);
    const account = activeUserId;
    const removed = await LocalDatabase.update([taskKey, stateKey, chatKey, ackKey], (values) => {
      const original = parse<TaskItem[]>(values[taskKey], []);
      const tasks = original.filter((task) => task.id !== taskId);
      const syncState = parse<LocalSyncState>(values[stateKey], { cursor: '0', rawTasks: {} });
      delete syncState.rawTasks[taskId];
      const chats = parse<Record<string, ChatMessage[]>>(values[chatKey], {});
      delete chats[taskId];
      return {
        values: {
          [taskKey]: JSON.stringify(tasks),
          [stateKey]: JSON.stringify(syncState),
          [chatKey]: JSON.stringify(chats),
          [ackKey]: JSON.stringify(parse<CommentAck[]>(values[ackKey], []).filter(item => item.taskId !== taskId)),
        },
        result: original.find(task => task.id === taskId),
      };
    });
    await removePhoto(account, removed);
  },
  async ingestPushTask(task: TaskItem): Promise<TaskItem | null> {
    const userId = activeUserId, generation = accountGeneration;
    if (userId === null) return null;
    const taskKey = scoped(LOCAL_TASKS_STORAGE_KEY), stateKey = scoped(SYNC_STATE_KEY);
    return LocalDatabase.update([taskKey, stateKey], (values) => {
      if (activeUserId !== userId || accountGeneration !== generation) throw new Error('Push account changed');
      const tasks = parse<TaskItem[]>(values[taskKey], []);
      const state = parse<LocalSyncState>(values[stateKey], { cursor: '0', rawTasks: {} });
      const existing = tasks.find((item) => item.id === task.id);
      // Push has no committed feed version: it must never overwrite canonical data.
      if (state.rawTasks[task.id]) return { values: {}, result: existing || null };
      if (existing) return { values: {}, result: existing };
      return { values: { [taskKey]: JSON.stringify([task, ...tasks]) }, result: task };
    });
  },

  /**
   * Auto-prune completed/cancelled tasks older than retentionDays (defaults to 7 days)
   */
  async pruneExpiredCompletedTasks(retentionDays: number = 7): Promise<TaskItem[]> {
    try {
      const currentTasks = await this.loadLocalTasks();
      if (currentTasks.length === 0) return [];

      const cutoffTime = Date.now() - retentionDays * 24 * 60 * 60 * 1000;

      const retainedTasks = currentTasks.filter((t) => {
        const isDone = t.status === 'Completed' || t.status === 'Cancelled';
        if (!isDone) return true; // keep all active tasks

        // Check completion timestamp
        if (t.completedAt) {
          const completedTimestamp = new Date(t.completedAt).getTime();
          if (!isNaN(completedTimestamp) && completedTimestamp < cutoffTime) {
            return false; // Prune expired task!
          }
        }
        return true;
      });

      if (retainedTasks.length !== currentTasks.length) {
        console.log(`🧹 [StorageService] Pruned ${currentTasks.length - retainedTasks.length} expired completed tasks (>7 days).`);
        await this.saveLocalTasks(retainedTasks);
      }
      return retainedTasks;
    } catch (err) {
      console.warn('[StorageService] Error pruning expired completed tasks:', err);
      return [];
    }
  },

  // ==========================================
  // 3. Local Scheduled Reminder Alarms Mappings
  // ==========================================
  async saveScheduledReminder(taskId: string, notificationIds: string[]): Promise<void> {
    const key = scoped(SCHEDULED_REMINDERS_KEY);
    await LocalDatabase.update([key], (values) => {
      const reminders = parse<Record<string, string[]>>(values[key], {});
      reminders[taskId] = notificationIds;
      return { values: { [key]: JSON.stringify(reminders) }, result: undefined };
    });
  },

  async loadScheduledReminders(): Promise<Record<string, string[]>> {
    try {
      const raw = await LocalDatabase.getItem(scoped(SCHEDULED_REMINDERS_KEY));
      if (raw) {
        return JSON.parse(raw) as Record<string, string[]>;
      }
    } catch (err) {
      console.warn('[StorageService] Error loading scheduled reminders:', err);
    }
    return {};
  },

  async removeScheduledReminder(taskId: string): Promise<string[]> {
    const key = scoped(SCHEDULED_REMINDERS_KEY);
    return LocalDatabase.update([key], (values) => {
      const reminders = parse<Record<string, string[]>>(values[key], {});
      const ids = reminders[taskId] || [];
      delete reminders[taskId];
      return { values: { [key]: JSON.stringify(reminders) }, result: ids };
    });
  },

  async clearAllScheduledReminders(): Promise<void> {
    await LocalDatabase.setItem(scoped(SCHEDULED_REMINDERS_KEY), JSON.stringify({}));
  },

  // ==========================================
  // 4. Offline ACK Outbox & Retry Queue
  // ==========================================
  async savePendingAck(taskId: string, ackType: 'delivered' | 'notified' | 'opened'): Promise<void> {
    const key = scoped(PENDING_ACKS_STORAGE_KEY);
    await LocalDatabase.update([key], (values) => {
      const acks = parse<Record<string, 'delivered' | 'notified' | 'opened'>>(values[key], {});
      const rank = { delivered: 1, notified: 2, opened: 3 };
      if (!acks[taskId] || rank[ackType] > rank[acks[taskId]]) acks[taskId] = ackType;
      return { values: { [key]: JSON.stringify(acks) }, result: undefined };
    });
  },

  async loadPendingAcks(): Promise<Record<string, 'delivered' | 'notified' | 'opened'>> {
    try {
      const raw = await LocalDatabase.getItem(scoped(PENDING_ACKS_STORAGE_KEY));
      if (raw) {
        return JSON.parse(raw) as Record<string, 'delivered' | 'notified' | 'opened'>;
      }
    } catch (err) {
      console.warn('[StorageService] Error loading pending ACKs:', err);
    }
    return {};
  },

  async removePendingAck(taskId: string, expected?: 'delivered' | 'notified' | 'opened'): Promise<void> {
    const key = scoped(PENDING_ACKS_STORAGE_KEY);
    await LocalDatabase.update([key], (values) => {
      const acks = parse<Record<string, 'delivered' | 'notified' | 'opened'>>(values[key], {});
      if (!expected || acks[taskId] === expected) delete acks[taskId];
      return { values: { [key]: JSON.stringify(acks) }, result: undefined };
    });
  },

  // ==========================================
  // 5. Global Teardown (On Logout)
  // ==========================================
  async clearAllLocalData(): Promise<void> {
    accountGeneration++;
    const keys = [LOCAL_TASKS_STORAGE_KEY, SCHEDULED_REMINDERS_KEY, PENDING_ACKS_STORAGE_KEY,
      SYNC_STATE_KEY, CHAT_KEY, COMMENT_ACKS_KEY, REQUESTS_KEY, OUTBOX_KEY, 'activity_dates_v1', 'activity_read_v1'].map(scoped);
    const account = activeUserId, tasksKey = scoped(LOCAL_TASKS_STORAGE_KEY);
    activeUserId = null;
    const rawTasks = await LocalDatabase.update([tasksKey], values => ({
      values: Object.fromEntries(keys.map(key => [key, null])), result: values[tasksKey],
    }));
    await universalStorage.removeItem(SESSION_STORAGE_KEY);
    await universalStorage.removeItem(LOCAL_TASKS_STORAGE_KEY);
    await cleanupTempDecryptedFiles();
    for (const task of parse<TaskItem[]>(rawTasks, [])) await removePhoto(account, task);
  },
};
