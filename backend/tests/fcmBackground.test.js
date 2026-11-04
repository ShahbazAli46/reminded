import { afterAll, expect, mock, test } from 'bun:test';
const config = { androidBackgroundPushEnabled: true, firebase: { projectId: 'test-project' } };
mock.module('../src/config/env.js', () => ({ config }));
mock.module('../src/config/database.js', () => ({ pool: {} }));
const { FcmService } = await import('../src/services/fcm.service');
FcmService.getGoogleAccessToken = async () => 'test-token';
const originalFetch = globalThis.fetch;
let request;
globalThis.fetch = async (_url, options) => {
  request = JSON.parse(options.body);
  return { ok: true };
};
afterAll(() => { globalThis.fetch = originalFetch; });
const payload = { title: 'New reminder', body: 'Open the app', data: { type: 'new_task', taskId: 'task-1' } };
test('Android headless push has no notification and exposes SDK 50 JSON-body metadata', async () => {
  config.androidBackgroundPushEnabled = true;
  await FcmService.sendToToken('native-token', payload, 7, 'android');
  expect(request.message.notification).toBeUndefined();
  expect(request.message.android).toEqual({ priority: 'HIGH' });
  const data = JSON.parse(request.message.data.body);
  expect(data).toMatchObject({ backgroundSync: '1', recipientId: '7', displayTitle: payload.title, taskId: 'task-1' });
  expect(data.eventId).toBeString();
  expect(request.message.data.title).toBeUndefined();
  expect(request.message.data.message).toBeUndefined();
});
test('iOS delivery retains visible notification', async () => {
  await FcmService.sendToToken('native-token', payload, 7, 'ios');
  expect(request.message.notification).toEqual({ title: payload.title, body: payload.body });
  expect(request.message.data).toEqual(payload.data);
});
test('rollout defaults can preserve old Android notification behavior', async () => {
  config.androidBackgroundPushEnabled = false;
  await FcmService.sendToToken('native-token', payload, 7, 'android');
  expect(request.message.notification).toEqual({ title: payload.title, body: payload.body });
});
test('Expo Android push is data-only with the same processing metadata', async () => {
  config.androidBackgroundPushEnabled = true;
  await FcmService.sendToToken('ExpoPushToken[test]', payload, 7, 'android');
  expect(request.title).toBeUndefined();
  expect(request.body).toBeUndefined();
  expect(request.data).toMatchObject({ backgroundSync: '1', recipientId: '7' });
});
