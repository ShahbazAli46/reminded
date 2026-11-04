import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { backgroundPushPayload } from './backgroundPushPayload';
import { StorageService } from './storageService';
import { LocalDatabase } from './localDatabase';
import { NotificationService } from './notificationService';
import { useAppStore } from '../store/useAppStore';
import { CryptoService } from './cryptoService';

const TASK_NAME = 'remindd-background-push-v1';
let work: Promise<unknown> = Promise.resolve();

/** Both foreground delivery and the native headless task enter this queue. */
export function processBackgroundPush(input: unknown): Promise<void> {
  const payload = backgroundPushPayload(input);
  if (Platform.OS !== 'android' || !payload) return Promise.resolve();
  const next = work.catch(() => {}).then(async () => {
    if (!await useAppStore.getState().restoreBackgroundSession()) return;
    const store = useAppStore.getState();
    const userId = store.currentUser!.id;
    if (String(userId) !== payload.recipientId) return;
    const token = store.authToken;
    const generation = StorageService.getAccountGeneration();
    const isCurrent = () => useAppStore.getState().authToken === token && StorageService.isActiveUser(userId)
      && StorageService.getAccountGeneration() === generation;
    const ledgerKey = `user:${userId}:background_push_events_v1`;
    const completed: string[] = JSON.parse(await LocalDatabase.getItem(ledgerKey) || '[]');
    if (!isCurrent() || completed.includes(payload.eventId)) return;
    // Never create or replace an identity key from a headless process.
    if (!await CryptoService.hasStoredIdentityKey() || !isCurrent()) return;
    await NotificationService.setupAndroidNotificationChannel();
    await useAppStore.getState().syncData(true);
    if (!isCurrent() || useAppStore.getState().syncError) throw new Error('Background reminder sync incomplete');
    const tasks = await StorageService.loadLocalTasks();
    if (!isCurrent()) return;
    // A task alert is displayed only after its canonical record has committed to SQLite.
    const task = payload.taskId ? tasks.find((item) => item.id === payload.taskId) : undefined;
    if (payload.taskId && !task) return;
    if (payload.displayTitle && NotificationService.isNotificationsEnabled()) {
      await Notifications.scheduleNotificationAsync({
        identifier: `push-${payload.eventId}`,
        content: {
          title: payload.displayTitle, body: payload.displayBody || '', sound: 'default',
          data: { type: payload.type, taskId: payload.taskId, localDisplay: true },
        },
        trigger: { channelId: 'reminders' },
      });
    }
    if (!isCurrent()) return;
    await LocalDatabase.setItem(ledgerKey, JSON.stringify([...completed, payload.eventId].slice(-200)));
  });
  work = next;
  return next;
}

// Defined during bundle evaluation, before React mounts, so a headless launch can find it.
if (Platform.OS === 'android') {
  TaskManager.defineTask(TASK_NAME, async ({ data, error }) => {
    if (error) { console.warn('[BackgroundPush] Native task error:', error.message); return; }
    await processBackgroundPush(data);
  });
}

export async function registerBackgroundNotifications(): Promise<void> {
  if (Platform.OS !== 'android') return;
  if (!await TaskManager.isTaskRegisteredAsync(TASK_NAME)) await Notifications.registerTaskAsync(TASK_NAME);
}
