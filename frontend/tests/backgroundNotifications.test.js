import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { backgroundPushPayload } from '../src/services/backgroundPushPayload';

const payload = { backgroundSync: '1', eventId: 'event-1', recipientId: '7', taskId: 'task-1',
  type: 'new_task', displayTitle: 'New reminder', displayBody: 'Open Reminder++ to view it.' };

describe('SDK 50 notification payloads', () => {
  test('reads native headless RemoteMessageSerializer bundle', () => {
    expect(backgroundPushPayload({ notification: { data: { body: JSON.stringify(payload) } } })).toEqual(payload);
  });
  test('reads Expo gateway and foreground data', () => {
    expect(backgroundPushPayload({ notification: { data: { body: JSON.stringify(payload) } } }).eventId).toBe('event-1');
    expect(backgroundPushPayload(payload)).toEqual(payload);
    expect(backgroundPushPayload({ request: { content: { data: payload } } })).toEqual(payload);
  });
  test('ignores local alerts, old pushes and malformed envelopes', () => {
    expect(backgroundPushPayload({ ...payload, localDisplay: true })).toBeNull();
    expect(backgroundPushPayload({ type: 'new_task', taskId: 'task-1' })).toBeNull();
    expect(backgroundPushPayload({ notification: { data: { body: '{' } } })).toBeNull();
  });
});

let events, ledger, syncError, tasks, active, hasKey, displayed, enabled;
const state = {
  authToken: 'session-7', currentUser: { id: 7 },
  restoreBackgroundSession: async () => true,
  syncData: async () => { events.push('sqlite-commit'); state.syncError = syncError; },
};
mock.module('react-native', () => ({ Platform: { OS: 'android' } }));
mock.module('expo-task-manager', () => ({ defineTask: () => {}, isTaskRegisteredAsync: async () => false }));
mock.module('expo-notifications', () => ({
  scheduleNotificationAsync: async request => { displayed = request; events.push('display'); }, registerTaskAsync: async () => {},
}));
mock.module('../src/services/storageService', () => ({ StorageService: {
  getAccountGeneration: () => 1, isActiveUser: () => active, loadLocalTasks: async () => tasks,
} }));
mock.module('../src/services/localDatabase', () => ({ LocalDatabase: {
  getItem: async () => ledger, setItem: async (_, value) => { ledger = value; events.push('dedup-commit'); },
} }));
mock.module('../src/services/notificationService', () => ({ NotificationService: {
  setupAndroidNotificationChannel: async () => {}, isNotificationsEnabled: () => enabled,
} }));
mock.module('../src/services/cryptoService', () => ({ CryptoService: { hasStoredIdentityKey: async () => hasKey } }));
mock.module('../src/store/useAppStore', () => ({ useAppStore: { getState: () => state } }));
mock.module('../src/services/chatPush', () => ({
  applyChatPush: async () => { events.push('chat-saved'); return true; },
}));
const { processBackgroundPush, processChatNotification } = await import('../src/services/backgroundNotifications');

beforeEach(() => {
  events = []; ledger = null; syncError = null; state.syncError = null;
  displayed = null; enabled = true;
  tasks = [{ id: 'task-1' }]; active = true; hasKey = true;
});
const chat = { taskId: 'task-1', commentId: 'c1', recipientId: '7' };
const push = { ...chat, type: 'new_comment', eventId: 'comment:c1', backgroundSync: '1' };
test('socket and push share a single private chat alert after save', async () => {
  await Promise.all([processChatNotification(chat), processBackgroundPush(push)]);
  expect(events).toEqual(['chat-saved', 'display', 'dedup-commit']);
  expect(displayed.trigger.channelId).toBe('chat-messages');
  expect(displayed.content.data).toEqual({ type: 'new_comment', taskId: 'task-1', commentId: 'c1', localDisplay: true });
  expect(displayed.content.sound).toBe('default');
});
test('push first works without socket or display text', async () => {
  await processBackgroundPush(push);
  await processChatNotification(chat);
  expect(events).toEqual(['chat-saved', 'display', 'dedup-commit']);
  expect(displayed.content.title).toBe('New message');
});
test('receipts, wrong recipients and disabled chat alerts stay silent', async () => {
  await processChatNotification({ ...chat, recipientId: '8' });
  await processBackgroundPush({ ...push, type: 'comment_delivered', eventId: 'delivered:c1', displayTitle: 'Receipt' });
  enabled = false;
  await processChatNotification(chat);
  expect(displayed).toBeNull();
  expect(events).toEqual(['chat-saved', 'dedup-commit', 'chat-saved', 'dedup-commit']);
});
test('persists canonical sync before displaying, deduplicates parallel foreground/headless callbacks', async () => {
  await Promise.all([processBackgroundPush(payload), processBackgroundPush(payload)]);
  expect(events).toEqual(['sqlite-commit', 'display', 'dedup-commit']);
});
test('does not show a task notification when sync fails; retry can succeed', async () => {
  syncError = 'offline';
  await expect(processBackgroundPush(payload)).rejects.toThrow('sync incomplete');
  expect(events).toEqual(['sqlite-commit']);
  syncError = null;
  await processBackgroundPush(payload);
  expect(events).toEqual(['sqlite-commit', 'sqlite-commit', 'display', 'dedup-commit']);
});
test('never shows a task notification if the task is missing from committed local records', async () => {
  tasks = [];
  await processBackgroundPush(payload);
  expect(events).toEqual(['sqlite-commit']);
});
test('ignores another account, logged-out account, or unavailable identity key', async () => {
  await processBackgroundPush({ ...payload, recipientId: '8' });
  active = false; await processBackgroundPush(payload);
  active = true; hasKey = false; await processBackgroundPush(payload);
  expect(events).toEqual([]);
});
