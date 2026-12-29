import { beforeEach, expect, mock, test } from 'bun:test';

let records, attempts, failure, changes, alarms;
mock.module('../src/services/chatAttachment', () => ({ clearChatAttachmentMemoryCache: () => {} }));
mock.module('react-native', () => ({ Platform: { OS: 'android' } }));
mock.module('expo-secure-store', () => ({ getItemAsync: async () => null }));
mock.module('../src/services/localDatabase', () => ({ LocalDatabase: {
  getItem: async (key) => records[key] ?? null,
  update: async (keys, update) => {
    const { values, result } = update(Object.fromEntries(keys.map(key => [key, records[key] ?? null])));
    Object.assign(records, values);
    return result;
  },
} }));
mock.module('../src/services/apiClient', () => ({ api: {
  updateTaskStatus: async (id, data) => {
    attempts.push([id, data.status]);
    if (failure) throw failure;
    return { success: true };
  },
  createTask: async () => { throw failure; },
  getDeltaSync: async (cursor) => ({ success: true, data: {
    cursor: changes.at(-1)?.sequence ?? cursor, changes, hasMore: false,
  } }),
} }));
mock.module('../src/services/cryptoService', () => ({ CryptoService: {
  loadTaskKey: async () => null, unwrapTaskKey: async () => null,
} }));
mock.module('../src/services/notificationService', () => ({
  formatLocalDueDate: () => '', NotificationService: {
    flushPendingAcks: async () => {}, reconcileScheduledReminders: async () => {},
    cancelTaskReminders: async () => {}, scheduleTaskReminders: async task => { alarms.push(task.dueAt); },
  },
}));

const { StorageService: storage } = await import('../src/services/storageService');
const { useAppStore: store } = await import('../src/store/useAppStore');
const status = (id, value = 'completed') => ({
  id, entityId: 'a', kind: 'status', payload: { status: value },
});
const refresh = () => store.getState().syncData(true);

beforeEach(async () => {
  records = {}; attempts = []; changes = []; alarms = [];
  failure = Object.assign(new Error('Task not found'), { status: 404 });
  await storage.activateUser(7);
  store.setState({ authToken: 'token', currentUser: { id: 7 }, syncError: null, tasks: [] });
});

test('old rejections pause across refreshes, keeping the newest local status until a matching upsert', async () => {
  const rejected = { failed: true, error: 'Task not found' };
  await storage.enqueueMutation({ ...status('first', 'pending'), ...rejected }, { id: 'a', status: 'Pending' });
  await storage.enqueueMutation({ ...status('second'), ...rejected }, { id: 'a', status: 'Completed' });
  await store.getState().uploadPendingChanges();
  await refresh();
  await refresh();
  expect(store.getState().syncError).toBeNull();
  expect(attempts).toHaveLength(2);
  expect(await storage.loadLocalTasks()).toEqual([{ id: 'a', status: 'Completed' }]);
  expect(await storage.loadPendingMutations()).toEqual([{ ...status('second'), waitingForTask: true }]);

  failure = null;
  changes = [{ sequence: '1', entity: 'task', id: 'a', operation: 'upsert',
    payload: { id: 'a', creator_id: 7, status: 'upcoming' } }];
  await refresh();
  expect(attempts.slice(2)).toEqual([['a', 'completed']]);
  expect(store.getState().tasks[0].status).toBe('Completed');
  expect(await storage.loadPendingMutations()).toEqual([]);
  expect(store.getState().syncError).toBeNull();
});

test('a new status replaces a deferred one, including with the 400 API response', async () => {
  failure.status = 400;
  await storage.enqueueMutation(status('old'));
  await refresh();
  expect(store.getState().syncError).toBeNull();
  await storage.enqueueMutation(status('new', 'upcoming'));
  failure = null;
  await refresh();
  expect(attempts).toEqual([['a', 'completed'], ['a', 'upcoming']]);
  expect(await storage.loadPendingMutations()).toEqual([]);
});

test('a failed create and its dependent status remain retryable', async () => {
  await storage.enqueueMutation({ kind: 'createTask', entityId: 'a', id: 'create', payload: {} });
  await storage.enqueueMutation(status('dependent'));
  await refresh();
  expect(store.getState().syncError).toContain('waiting to send');
  expect((await storage.loadPendingMutations()).map(job => job.failed)).toEqual([true, true]);
});

test('other 404s still warn until a successful retry', async () => {
  failure.message = 'Route not found';
  await storage.enqueueMutation(status('retry'));
  await refresh();
  expect(store.getState().syncError).toContain('waiting to send');
  failure = null;
  await refresh();
  expect(store.getState().syncError).toBeNull();
  expect(await storage.loadPendingMutations()).toEqual([]);
});

for (const creator of [7, 8]) {
  test('schedule sync updates alarms and attributes only incoming edits for creator ' + creator, async () => {
    const dates = [1, 2, 3].map(hours => new Date(Date.now() + hours * 3600000).toISOString());
    const change = (index, actor) => ({ sequence: String(index + 1), entity: 'task', id: 'a', operation: 'upsert',
      payload: { id: 'a', creator_id: creator, assignee_id: creator === 7 ? 8 : 7, status: 'upcoming',
        read_state: 'opened', due_at: dates[index], previous_due_at: dates[index - 1], rescheduled_by: actor } });
    for (const event of [change(0), change(1, 8), change(2, 7)]) {
      changes = [event];
      await refresh();
      expect(store.getState().syncError).toBeNull();
    }
    expect(alarms).toEqual(dates);
    const [task] = await storage.loadLocalTasks();
    expect(task.dueAt).toBe(dates[2]);
    expect(task.activityHistory.filter(item => item.kind === 'rescheduled')).toMatchObject([
      { previousDueAt: dates[0], newDueAt: dates[1] },
    ]);
  });
}
