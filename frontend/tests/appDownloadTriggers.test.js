import { beforeEach, expect, mock, test } from 'bun:test';
let resume, network, handlers, downloads, uploads, lastResponse, ledger;
let taskList = [{ id: 'task-1' }];
const state = {
  authToken: 'token-7', currentUser: { id: 7 },
  get tasks() { return taskList; },
  initSession: async () => {}, syncData: async () => { downloads++; },
  uploadPendingChanges: async () => { uploads++; }, setOffline: () => {},
  selectTask: () => {}, navigateTo: () => {},
};
mock.module('react/jsx-dev-runtime', () => ({ jsxDEV: () => null }));
mock.module('react/jsx-runtime', () => ({ jsx: () => null, jsxs: () => null }));
mock.module('react', () => ({ default: { useEffect: (effect) => effect(), createElement: () => null } }));
mock.module('react-native', () => ({
  StyleSheet: { create: (value) => value }, View: () => null, useColorScheme: () => 'light',
  AppState: { addEventListener: (_, callback) => { resume = callback; return { remove: () => {} }; } },
}));
mock.module('expo-status-bar', () => ({ StatusBar: () => null }));
mock.module('@expo-google-fonts/plus-jakarta-sans', () => ({
  useFonts: () => [true], PlusJakartaSans_400Regular: {}, PlusJakartaSans_500Medium: {},
  PlusJakartaSans_600SemiBold: {}, PlusJakartaSans_700Bold: {},
}));
mock.module('@expo-google-fonts/roboto', () => ({ Roboto_400Regular: {}, Roboto_500Medium: {}, Roboto_700Bold: {} }));
mock.module('@react-native-community/netinfo', () => ({ default: { addEventListener: (callback) => { network = callback; return () => {}; } } }));
mock.module('expo-notifications', () => ({ getLastNotificationResponseAsync: async () => lastResponse }));
mock.module('../src/navigation/AppNavigator', () => ({ AppNavigator: () => null }));
mock.module('../src/components/common/AppAlert', () => ({ AppAlertProvider: () => null }));
mock.module('../src/components/common/IncomingTaskToast', () => ({ IncomingTaskToast: () => null }));
mock.module('../src/store/useAppStore', () => ({ useAppStore: { getState: () => state } }));
mock.module('../src/services/localDatabase', () => ({ LocalDatabase: {
  getItem: async (key) => ledger.get(key), setItem: async (key, value) => { ledger.set(key, value); },
} }));
mock.module('../src/services/notificationService', () => ({ NotificationService: {
  setupNotificationListeners: (callbacks) => { handlers = callbacks; return () => {}; },
  reconcileDueAlarms: async () => {},
} }));
mock.module('../src/services/backgroundNotifications', () => ({
  processBackgroundPush: async () => { downloads++; }, registerBackgroundNotifications: async () => {},
}));
const { default: App } = await import('../App');
const settle = async () => { for (let i = 0; i < 25; i++) await Promise.resolve(); };
const response = (id, data) => ({ actionIdentifier: 'default', notification: { request: { identifier: id, content: { data } } } });
beforeEach(() => { downloads = 0; uploads = 0; lastResponse = null; ledger = new Map(); taskList = [{ id: 'task-1' }]; });
test('ordinary startup and resume do not download reminders', async () => {
  App(); await settle(); expect(downloads).toBe(0);
  resume('active'); await settle(); expect(downloads).toBe(0); expect(uploads).toBe(1);
});
test('new remote delivery requests download while local alarm callbacks do not', async () => {
  App(); await settle();
  await handlers.onReceived({ request: { content: { data: { type: 'reminder_alarm' } } } });
  await handlers.onReceived({ request: { content: { data: { type: 'new_task' } } } });
  await handlers.onReceived({ request: { content: { data: { backgroundSync: '1' } } } });
  expect(downloads).toBe(2);
});
test('local notification taps open saved tasks without fetching', async () => {
  App(); await settle();
  handlers.onResponse(response('local-1', { type: 'reminder_alarm', taskId: 'task-1' })); await settle();
  handlers.onResponse(response('local-2', { localDisplay: true, taskId: 'task-1' })); await settle();
  expect(downloads).toBe(0);
});
test('legacy remote taps sync even with cached task and consumed cold response is not replayed', async () => {
  lastResponse = response('remote-1', { type: 'new_comment', taskId: 'task-1' });
  App(); await settle(); expect(downloads).toBe(1);
  App(); await settle(); expect(downloads).toBe(1);
});
