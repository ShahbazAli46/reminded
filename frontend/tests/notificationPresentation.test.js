import { expect, mock, test } from 'bun:test';

// Load the actual service and capture the handler passed to Expo; no device UI runs.
let nativeHandler;
mock.module('expo-notifications', () => ({
  setNotificationHandler: (handler) => { nativeHandler = handler; },
}));
mock.module('react-native', () => ({ Platform: { OS: 'android' } }));
mock.module('../src/services/apiClient', () => ({ api: {} }));
mock.module('../src/services/storageService', () => ({ StorageService: {} }));
const { NotificationService } = await import('../src/services/notificationService');
const present = (data) => nativeHandler.handleNotification({ request: { content: { data } } });

test('foreground transport hint stays silent; post-save local alert is visible', async () => {
  NotificationService.setNotificationsEnabled(true);
  expect(await present({ backgroundSync: '1', type: 'new_task' })).toEqual({
    shouldShowAlert: false, shouldPlaySound: false, shouldSetBadge: false,
  });
  expect(await present({ localDisplay: true, type: 'new_task', taskId: 'task-1' })).toEqual({
    shouldShowAlert: true, shouldPlaySound: true, shouldSetBadge: true,
  });
});
test('notification preference also suppresses locally displayed alerts', async () => {
  NotificationService.setNotificationsEnabled(false);
  expect(await present({ localDisplay: true, type: 'new_task' })).toEqual({
    shouldShowAlert: false, shouldPlaySound: false, shouldSetBadge: false,
  });
});
