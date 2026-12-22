import { beforeEach, expect, mock, test } from 'bun:test';
const user = { id: 7, phoneNumber: '+923001234567', name: 'Test' };
let generation = 1, activeUser = 7, uploads = 0, downloads = 0, releaseUpload, blockUpload = false;
let rejectDownload, blockDownload = false;
let tasks = [], session = { authToken: 'token-7', currentUser: user, notificationsEnabled: true };
mock.module('react-native', () => ({ Platform: { OS: 'android' } }));
mock.module('../src/services/apiClient', () => ({ api: {
  setToken: () => {}, verifyOtp: async () => ({ success: true, data: { token: 'token-7', user, isNewUser: false } }),
} }));
mock.module('../src/services/cryptoService', () => ({ CryptoService: { getOrCreateIdentityKeypair: async () => ({ publicKey: 'test' }) } }));
mock.module('../src/services/storageService', () => ({ StorageService: {
  getAccountGeneration: () => generation, isActiveUser: (id) => activeUser === id,
  activateUser: async (id) => { if (activeUser !== id) generation++; activeUser = id; },
  loadSession: async () => session, saveSession: async () => {}, loadLocalTasks: async () => tasks,
  loadLocalChats: async () => ({}), loadLocalRequests: async () => [],
  enqueueMutation: async (_, task) => { if (task) tasks = [task]; },
} }));
mock.module('../src/services/notificationService', () => ({ NotificationService: {
  flushPendingAcks: async () => {}, reconcileScheduledReminders: async () => {},
  reconcileDueAlarms: async () => {}, setNotificationsEnabled: () => {},
  registerForPushNotifications: async () => null, scheduleTaskReminders: async () => {}, cancelTaskReminders: async () => {},
} }));
mock.module('../src/services/syncService', () => ({
  flushPendingMutations: async () => { uploads++; if (blockUpload) { blockUpload = false; await new Promise((resolve) => { releaseUpload = resolve; }); } return false; },
  syncUserData: async () => { downloads++; if (blockDownload) { blockDownload = false; await new Promise((_, reject) => { rejectDownload = reject; }); } },
}));
const { useAppStore } = await import('../src/store/useAppStore');
const settle = async () => { for (let i = 0; i < 15; i++) await Promise.resolve(); };
beforeEach(() => {
  uploads = 0; downloads = 0; blockUpload = false; blockDownload = false; releaseUpload = undefined; tasks = [];
  activeUser = 7;
  useAppStore.setState({ authToken: 'token-7', currentUser: user, tasks: [], isOffline: false });
});
test('repeated Activity navigation does not fetch or upload', async () => {
  const { navigateTo } = useAppStore.getState();
  navigateTo('Activity');
  navigateTo('TaskList');
  navigateTo('Activity');
  expect(downloads).toBe(0);
  expect(uploads).toBe(0);
});
test('restoring an existing session only retries outgoing writes', async () => {
  await useAppStore.getState().initSession(); await settle();
  expect(uploads).toBeGreaterThan(0); expect(downloads).toBe(0);
});
test('reconnection retries outgoing writes without requesting changes', async () => {
  useAppStore.getState().setOffline(true); useAppStore.getState().setOffline(false); await settle();
  expect(uploads).toBeGreaterThan(0); expect(downloads).toBe(0);
});
test('explicit manual or remote-push sync downloads even without cooldown', async () => {
  await useAppStore.getState().syncData(true); await useAppStore.getState().syncData(true);
  expect(downloads).toBe(2);
});
test('verified login downloads initial account changes', async () => {
  await useAppStore.getState().verifyOtp('654321'); await settle();
  expect(downloads).toBe(1);
});
test('creating a task uploads its mutation without downloading changes', async () => {
  await useAppStore.getState().addTask({ id: 'task-1', title: 'Test', status: 'Upcoming' }, { id: 'task-1' }); await settle();
  expect(uploads).toBeGreaterThan(0); expect(downloads).toBe(0);
});
test('push arriving during an upload queues a download after that upload', async () => {
  blockUpload = true;
  const outgoing = useAppStore.getState().uploadPendingChanges();
  expect(downloads).toBe(0);
  const push = useAppStore.getState().syncData(true);
  expect(downloads).toBe(0);
  releaseUpload(); await Promise.all([outgoing, push]);
  expect(downloads).toBe(1); expect(uploads).toBe(2);
});

test('a failed download pass does not discard another push queued while it ran', async () => {
  blockDownload = true;
  const firstPush = useAppStore.getState().syncData(true);
  await settle();
  expect(downloads).toBe(1);
  const secondPush = useAppStore.getState().syncData(true);
  rejectDownload(new Error('temporary network failure'));
  await Promise.all([firstPush, secondPush]);
  expect(downloads).toBe(2);
  expect(useAppStore.getState().syncError).toBeNull();
});

test('status and contact responses upload changes without downloading', async () => {
  useAppStore.setState({ tasks: [{ id: 'task-1', title: 'Test', status: 'Upcoming' }],
    pendingRequests: [{ id: 'request-1', senderId: 8 }] });
  useAppStore.getState().updateTaskStatus('task-1', 'Done, pending confirmation');
  await settle();
  useAppStore.getState().respondToSyncedRequest('request-1', 'accept');
  await settle();
  expect(uploads).toBeGreaterThanOrEqual(2);
  expect(downloads).toBe(0);
});
