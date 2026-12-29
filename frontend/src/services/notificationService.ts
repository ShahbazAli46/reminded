import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './apiClient';
import { StorageService } from './storageService';
import type { TaskItem } from '../components/tasks/TaskRowCard';
import { readableReminderOffset, uniqueReminderOffsets } from '../utils/intervalReminders';

let _notificationsEnabled = true;
let _notificationListener: Notifications.Subscription | null = null;
let _responseListener: Notifications.Subscription | null = null;
let _cachedFcmToken: string | null = null;
const alarmQueue = new Map<string, Promise<unknown>>();
function serializeAlarms<T>(taskId: string, work: () => Promise<T>): Promise<T> {
  const result = (alarmQueue.get(taskId) || Promise.resolve()).catch(() => {}).then(work);
  alarmQueue.set(taskId, result);
  const cleanup = () => { if (alarmQueue.get(taskId) === result) alarmQueue.delete(taskId); };
  result.then(cleanup, cleanup);
  return result;
}

// 1. Configure OS notification presentation handler
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const hint = notification.request.content.data?.backgroundSync === '1';
    return {
      shouldShowAlert: _notificationsEnabled && !hint,
      shouldPlaySound: _notificationsEnabled && !hint,
      shouldSetBadge: _notificationsEnabled && !hint,
    };
  },
});

export interface NotificationHandlers {
  onReceived?: (notification: Notifications.Notification) => void;
  onResponse?: (response: Notifications.NotificationResponse) => void;
}

/**
 * Helper: Formats an absolute UTC Date / ISO string into a friendly local timezone string
 * e.g. "Today · 5:00 PM", "Tomorrow · 10:00 AM", or "Fri, Oct 24 · 3:30 PM"
 */
export function formatLocalDueDate(dueAtInput: string | Date | undefined, fallbackText?: string): string {
  if (!dueAtInput) return fallbackText || 'Today · 5:00 PM';
  const d = typeof dueAtInput === 'string' ? new Date(dueAtInput) : dueAtInput;
  if (isNaN(d.getTime())) return fallbackText || 'Today · 5:00 PM';

  const now = new Date();
  const isToday =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();

  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow =
    d.getDate() === tomorrow.getDate() &&
    d.getMonth() === tomorrow.getMonth() &&
    d.getFullYear() === tomorrow.getFullYear();

  const timeStr = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  if (isToday) return `Today · ${timeStr}`;
  if (isTomorrow) return `Tomorrow · ${timeStr}`;

  const dayName = d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  return `${dayName} · ${timeStr}`;
}

function getRepeatTrigger(
  dueDate: Date,
  repeatPattern: NonNullable<TaskItem['repeatPattern']>
): Notifications.NotificationTriggerInput | null {
  if (repeatPattern === 'none') return null;
  const hour = dueDate.getHours();
  const minute = dueDate.getMinutes();

  if (repeatPattern === 'daily') {
    return { hour, minute, repeats: true };
  }
  if (repeatPattern === 'weekly') {
    // Expo uses 1–7 for Sunday–Saturday on Android calendar triggers.
    return { weekday: dueDate.getDay() + 1, hour, minute, repeats: true };
  }
  return {
    repeats: true,
    day: dueDate.getDate(),
    hour,
    minute,
  };
}

export const NotificationService = {
  /**
   * Sync active notification preference
   */
  setNotificationsEnabled(enabled: boolean) {
    _notificationsEnabled = enabled;
  },

  isNotificationsEnabled(): boolean {
    return _notificationsEnabled;
  },

  getFcmToken(): string | null {
    return _cachedFcmToken;
  },

  /**
   * Setup Android notification channel (required for Android 8.0+)
   */
  async setupAndroidNotificationChannel(): Promise<void> {
    if (Platform.OS === 'android') {
      try {
        await Notifications.setNotificationChannelAsync('reminders', {
          name: 'Reminders & Tasks',
          description: 'High-priority alerts for incoming tasks and deadlines',
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#0F766E',
          sound: 'default',
          enableVibrate: true,
          showBadge: true,
        });
        await Notifications.setNotificationChannelAsync('chat-messages', {
          name: 'Chat messages',
          description: 'Text and voice replies to shared reminders',
          importance: Notifications.AndroidImportance.HIGH,
          sound: 'default',
          enableVibrate: true,
          vibrationPattern: [0, 180, 100, 180],
          showBadge: true,
        });
      } catch (err) {
        console.warn('[NotificationService] Error setting up Android notification channel:', err);
      }
    }
  },

  /**
   * Request system notification permissions from iOS / Android
   */
  async requestPermissions(): Promise<boolean> {
    if (Platform.OS === 'web') return false;
    try {
      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;
      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }
      return finalStatus === 'granted';
    } catch (err) {
      console.warn('[NotificationService] Error requesting notification permissions:', err);
      return false;
    }
  },

  /**
   * Register for push notifications with intelligent Delta-Sync
   */
  async registerForPushNotifications(options?: { forceSync?: boolean }): Promise<string | null> {
    if (Platform.OS === 'web') return null;

    try {
      await this.setupAndroidNotificationChannel();

      const hasPermission = await this.requestPermissions();
      if (!hasPermission) {
        return null;
      }

      const generation = StorageService.getAccountGeneration();
      const nativeToken = await Notifications.getDevicePushTokenAsync();
      const pushToken = nativeToken?.data;
      if (typeof pushToken !== 'string' || !pushToken || generation !== StorageService.getAccountGeneration()) return null;

      _cachedFcmToken = pushToken;

      const session = await StorageService.loadSession();
      const lastSyncedToken = session?.lastSyncedFcmToken;
      const isTokenChanged = lastSyncedToken !== pushToken;

      await StorageService.saveSession({ fcmToken: pushToken });

      if (!options?.forceSync && !isTokenChanged && lastSyncedToken) {
        console.log('⚡ [NotificationService] FCM token unchanged. Skipped server sync.');
        return pushToken;
      }

      console.log('🔄 [NotificationService] Syncing new/updated FCM token to backend...');
      const platformName = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
      if (generation !== StorageService.getAccountGeneration()) return null;
      const response = await api.registerFcmToken(pushToken, platformName);
      if (!response?.success || generation !== StorageService.getAccountGeneration()) return null;

      await StorageService.saveSession({ lastSyncedFcmToken: pushToken });
      console.log('✅ [NotificationService] FCM token synced with server successfully.');

      return pushToken;
    } catch (err: any) {
      console.warn('[NotificationService] registerForPushNotifications note:', err.message);
      return _cachedFcmToken;
    }
  },

  /**
   * Schedule multi-trigger local reminder alarms:
   * 1. Exact due alarm at dueAt timestamp.
   * 2. Pre-reminder notifications for each remindBefore offset (e.g. 15m, 5m before).
   * 3. Prevents duplicates and guards against past timestamps.
   */
  async scheduleTaskReminders(
    task: TaskItem, customDueAt?: Date | string, customRemindBefore?: string[]
  ): Promise<string[]> {
    const generation = StorageService.getAccountGeneration();
    return serializeAlarms(task.id, () => generation === StorageService.getAccountGeneration()
      ? this.scheduleTaskRemindersNow(task, customDueAt, customRemindBefore) : Promise.resolve([]));
  },

  async scheduleTaskRemindersNow(
    task: TaskItem,
    customDueAt?: Date | string,
    customRemindBefore?: string[]
  ): Promise<string[]> {
    if (!_notificationsEnabled || Platform.OS === 'web' || task.status !== 'Upcoming') {
      return [];
    }

    const generation = StorageService.getAccountGeneration();
    const scheduledIds: string[] = [];
    try {
      // 1. Cancel any previous alarms for this task first (preventing duplicates)
      await this.cancelTaskRemindersNow(task.id);
      if (generation !== StorageService.getAccountGeneration()) return [];

      // 2. Resolve due timestamp
      let dueTimestamp: number | null = null;
      if (customDueAt) {
        dueTimestamp = new Date(customDueAt).getTime();
      } else if (task.dueAt) {
        dueTimestamp = new Date(task.dueAt).getTime();
      }

      if (!dueTimestamp || isNaN(dueTimestamp)) {
        return [];
      }

      const now = Date.now();

      // 3. Schedule Exact Due Alarm (if in the future)
      if (dueTimestamp > now) {
        try {
          const dueAlarmId = await Notifications.scheduleNotificationAsync({
            content: {
              title: `⏰ Reminder: ${task.title}`,
              body: `Assigned by ${task.assignerName || 'a contact'}. Due right now!`,
              data: { taskId: task.id, type: 'reminder_alarm' },
              sound: 'default',
              priority: Notifications.AndroidNotificationPriority.MAX,
              categoryIdentifier: 'REMINDER_ACTIONS',
            },
            trigger: new Date(dueTimestamp),
          });
          if (dueAlarmId) scheduledIds.push(dueAlarmId);
        } catch (err) {
          console.warn('[NotificationService] Error scheduling exact due alarm:', err);
        }
      }

      // Recurring reminders are scheduled locally on each device. The backend
      // only carries the repeat preference once; it never sends repeat pushes.
      const repeatTrigger = getRepeatTrigger(new Date(dueTimestamp), task.repeatPattern || 'none');
      if (repeatTrigger) {
        try {
          const repeatAlarmId = await Notifications.scheduleNotificationAsync({
            content: {
              title: `⏰ Reminder: ${task.title}`,
              body: `Repeats ${task.repeatPattern}. Due at ${task.dueDateText || 'scheduled time'}.`,
              data: { taskId: task.id, type: 'reminder_alarm', repeatPattern: task.repeatPattern },
              sound: 'default',
              priority: Notifications.AndroidNotificationPriority.MAX,
              categoryIdentifier: 'REMINDER_ACTIONS',
            },
            trigger: repeatTrigger,
          });
          if (repeatAlarmId) scheduledIds.push(repeatAlarmId);
        } catch (err) {
          console.warn('[NotificationService] Error scheduling repeating alarm:', err);
        }
      }

      // 4. Schedule Pre-Reminder Offsets (e.g., 15 min, 5 min before)
      const offsets = customRemindBefore || task.remindBefore || ['15 min', '5 min'];
      for (const offsetMs of uniqueReminderOffsets(offsets)) {
        if (generation !== StorageService.getAccountGeneration()) return [];
        const offsetStr = readableReminderOffset(offsetMs);
        const triggerTime = dueTimestamp - offsetMs;

        if (triggerTime > now) {
          try {
            const preAlarmId = await Notifications.scheduleNotificationAsync({
              content: {
                title: `⏰ Upcoming: ${task.title} (in ${offsetStr})`,
                body: `Assigned by ${task.assignerName || 'a contact'}. Due at ${task.dueDateText || 'scheduled time'}.`,
                data: { taskId: task.id, type: 'reminder_alarm' },
                sound: 'default',
                categoryIdentifier: 'REMINDER_ACTIONS',
              },
              trigger: new Date(triggerTime),
            });
            if (preAlarmId) scheduledIds.push(preAlarmId);
          } catch (err) {
            console.warn(`[NotificationService] Error scheduling pre-alarm (${offsetStr}):`, err);
          }
        }
      }

      // 5. Persist scheduled notification IDs mapped to task.id
      if (generation !== StorageService.getAccountGeneration()) return [];
      if (scheduledIds.length > 0) {
        await StorageService.saveScheduledReminder(task.id, scheduledIds);
        console.log(`🔔 [NotificationService] Scheduled ${scheduledIds.length} alarms for task "${task.title}".`);
      }

      return scheduledIds;
    } catch (err) {
      console.warn('[NotificationService] Error in scheduleTaskReminders:', err);
      return [];
    } finally {
      if (generation !== StorageService.getAccountGeneration()) {
        await Promise.allSettled(scheduledIds.map((id) => Notifications.cancelScheduledNotificationAsync(id)));
      }
    }
  },

  /**
   * Cancel all pending scheduled reminder alarms for a specific taskId
   */
  async cancelTaskReminders(taskId: string): Promise<void> {
    const generation = StorageService.getAccountGeneration();
    return serializeAlarms(taskId, async () => {
      if (generation === StorageService.getAccountGeneration()) await this.cancelTaskRemindersNow(taskId);
    });
  },

  async cancelTaskRemindersNow(taskId: string): Promise<void> {
    if (Platform.OS === 'web') return;
    try {
      const scheduledIds = await StorageService.removeScheduledReminder(taskId);
      if (scheduledIds && scheduledIds.length > 0) {
        await Promise.allSettled(
          scheduledIds.map((id) => Notifications.cancelScheduledNotificationAsync(id))
        );
        console.log(`🔕 [NotificationService] Cancelled ${scheduledIds.length} alarms for task ${taskId}.`);
      }
    } catch (err) {
      console.warn('[NotificationService] Error cancelling task reminders:', err);
    }
  },

  /**
   * Reconcile local scheduled reminders on app boot:
   * Prunes past triggers and verifies active upcoming tasks have scheduled alarms.
   */
  async reconcileScheduledReminders(tasks: TaskItem[]): Promise<void> {
    if (Platform.OS === 'web') return;
    try {
      const generation = StorageService.getAccountGeneration();
      const allReminders = await StorageService.loadScheduledReminders();
      const now = Date.now();

      for (const task of tasks) {
        if (generation !== StorageService.getAccountGeneration()) return;
        const isUpcoming = task.status === 'Upcoming';
        const hasDueTime = task.dueAt ? new Date(task.dueAt).getTime() > now : false;

        if (isUpcoming && hasDueTime) {
          const existingIds = allReminders[task.id];
          if (!existingIds || existingIds.length === 0) {
            // Reschedule missing alarms
            await this.scheduleTaskReminders(task);
          }
        } else if (!isUpcoming) {
          // Cancel alarms for completed/cancelled tasks
          if (allReminders[task.id]) {
            await this.cancelTaskReminders(task.id);
          }
        }
      }
    } catch (err) {
      console.warn('[NotificationService] Error reconciling reminders:', err);
    }
  },

  /**
   * Core Handler: Ingests incoming push notification payload:
   * 1. Reconstructs TaskItem with local timezone formatting.
   * 2. Commits task to local persistent database.
   * 3. Dispatches to active Zustand store.
   * 4. Schedules local OS reminder alarms.
   */
  async handleIncomingTaskNotification(
    data: Record<string, any>,
    fallbackTitle?: string | null,
    fallbackBody?: string | null
  ): Promise<TaskItem | null> {
    try {
      const generation = StorageService.getAccountGeneration();
      const session = await StorageService.loadSession();
      const digits = (value: unknown) => typeof value === 'string' ? value.replace(/\D/g, '') : '';
      const recipient = digits(data.assigneePhone);
      const accountPhone = digits(session?.currentUser?.phoneNumber || session?.phoneNumber);
      if (!data.taskId || !session?.authToken || !session.currentUser?.id ||
          !StorageService.isActiveUser(Number(session.currentUser.id)) || !recipient || recipient !== accountPhone ||
          generation !== StorageService.getAccountGeneration()) return null;
      const taskId = data.taskId;
      const title = data.title || fallbackTitle || 'New Reminder';
      const note = data.note || fallbackBody || '';
      const assignerName = data.senderName || 'A contact';
      const assignerInitials = data.senderInitials || assignerName.slice(0, 2).toUpperCase();

      let remindBeforeList: string[] = ['15 min', '5 min'];
      if (typeof data.remindBefore === 'string') {
        try {
          remindBeforeList = JSON.parse(data.remindBefore);
        } catch {}
      } else if (Array.isArray(data.remindBefore)) {
        remindBeforeList = data.remindBefore;
      }
      const repeatPattern = data.repeatPattern || 'none';

      const isoDueAt = data.dueAt || undefined;
      const formattedDueText = formatLocalDueDate(isoDueAt, data.dueDateText);

      const taskItem: TaskItem = {
        id: taskId,
        title,
        note: note || undefined,
        assignerName,
        assignerInitials,
        assignerPhone: data.senderPhone || undefined,
        assigneeName: data.assigneeName || 'Me',
        assigneePhone: data.assigneePhone || undefined,
        assigneeInitials: 'ME',
        isCreatedByMe: false,
        dueDateText: formattedDueText,
        dueAt: isoDueAt,
        remindBefore: remindBeforeList,
        repeatPattern,
        priority: (data.priority as any) || 'Medium',
        status: 'Upcoming',
        deliveryStatus: 'delivered', // 2 ticks
        attachmentName: data.attachmentName || undefined,
        audioNoteDuration: data.audioNoteDuration || undefined,
      };

      // 1. Commit to persistent local database
      const savedTask = await StorageService.ingestPushTask(taskItem);
      if (!savedTask || generation !== StorageService.getAccountGeneration()) return null;

      // 2. Send Delivery Acknowledgment back to backend (single tick -> double tick)
      await StorageService.savePendingAck(taskId, 'delivered');
      if (generation !== StorageService.getAccountGeneration()) return null;

      // 3. Schedule local reminder alarms
      if (savedTask.status === 'Upcoming') await this.scheduleTaskReminders(savedTask);

      return savedTask;
    } catch (err) {
      console.warn('[NotificationService] Error handling incoming task push:', err);
      return null;
    }
  },

  /**
   * Drain any queued offline ACKs to the server
   */
  async flushPendingAcks(): Promise<void> {
    try {
      const generation = StorageService.getAccountGeneration();
      const chatAcks = await StorageService.loadCommentAcks();
      for (const { taskId, commentId } of chatAcks) {
        if (generation !== StorageService.getAccountGeneration()) return;
        try {
          const response = await api.ackCommentDelivered(taskId, commentId);
          if (generation !== StorageService.getAccountGeneration()) return;
          if (response?.success && response.data?.commentId === commentId) {
            await StorageService.finishCommentAck(taskId, commentId);
          }
        } catch { /* Retain the receipt for the next upload. */ }
      }
      if (generation !== StorageService.getAccountGeneration()) return;
      const pending = await StorageService.loadPendingAcks();
      const entries = Object.entries(pending);
      if (entries.length === 0) return;

      console.log(`📤 [NotificationService] Flushing ${entries.length} pending offline ACKs...`);
      for (const [taskId, ackType] of entries) {
        if (generation !== StorageService.getAccountGeneration()) return;
        try {
          if (ackType === 'delivered') {
            await api.ackTaskDelivered(taskId);
          } else if (ackType === 'notified') {
            await api.ackTaskNotified(taskId);
          } else if (ackType === 'opened') {
            await api.markTaskRead(taskId);
          }
          if (generation !== StorageService.getAccountGeneration()) return;
          await StorageService.removePendingAck(taskId, ackType);
        } catch {
          // Still offline, will retry on next check
        }
      }
    } catch (err) {
      console.warn('[NotificationService] Error flushing pending ACKs:', err);
    }
  },

  /**
   * Catch up on any scheduled reminder alarms that elapsed while phone was asleep/offline
   */
  async reconcileDueAlarms(tasks: TaskItem[]): Promise<void> {
    try {
      const generation = StorageService.getAccountGeneration();
      const now = Date.now();
      for (const task of tasks) {
        if (generation !== StorageService.getAccountGeneration()) return;
        if (!task.isCreatedByMe && task.dueAt && task.status === 'Upcoming') {
          const dueTime = new Date(task.dueAt).getTime();
          if (
            !isNaN(dueTime) &&
            dueTime <= now &&
            task.deliveryStatus !== 'notified' &&
            task.deliveryStatus !== 'opened'
          ) {
            // Task has fired! Acknowledge notified state (3 ticks)
            await StorageService.updateLocalTaskDelivery(task.id, 'notified');
            if (generation !== StorageService.getAccountGeneration()) return;
            await StorageService.savePendingAck(task.id, 'notified');
          }
        }
      }
    } catch (err) {
      console.warn('[NotificationService] Error in reconcileDueAlarms:', err);
    }
  },

  /**
   * Initialize notification listeners
   */
  setupNotificationListeners(handlers?: NotificationHandlers): () => void {
    this.removeNotificationListeners();

    _notificationListener = Notifications.addNotificationReceivedListener((notification) => {
      const content = notification.request.content;
      const data = content.data as Record<string, any> | undefined;
      console.log('📩 [NotificationService] Received notification:', content.title, data);

      // If local reminder alarm fired on screen, immediately acknowledge notified state (3 ticks)
      if (data?.type === 'reminder_alarm' && data?.taskId) {
        const generation = StorageService.getAccountGeneration();
        StorageService.loadLocalTasks().then((tasks) => {
          const task = tasks.find((item) => item.id === data.taskId);
          if (generation === StorageService.getAccountGeneration() && task && !task.isCreatedByMe) {
            return StorageService.savePendingAck(data.taskId, 'notified');
          }
        }).catch(console.warn);
      }

      if (handlers?.onReceived) {
        Promise.resolve(handlers.onReceived(notification)).catch((err) =>
          console.warn('[NotificationService] Received notification handler failed:', err),
        );
      }
    });

    if (Platform.OS !== 'web' && typeof Notifications.setNotificationCategoryAsync === 'function') {
      Notifications.setNotificationCategoryAsync('REMINDER_ACTIONS', [
        { identifier: 'SNOOZE_15M', buttonTitle: 'Snooze 15m', options: { opensAppToForeground: false } },
        { identifier: 'SNOOZE_1H', buttonTitle: 'Snooze 1h', options: { opensAppToForeground: false } },
        { identifier: 'MARK_DONE', buttonTitle: 'Mark Done', options: { opensAppToForeground: false } },
      ]).catch((err) => console.warn('[NotificationService] Category setup failed:', err));
    }

    _responseListener = Notifications.addNotificationResponseReceivedListener((response) => {
      console.log('👆 [NotificationService] User tapped notification:', response.notification.request.content.title);
      const data = response.notification.request.content.data as Record<string, any> | undefined;
      if (data?.taskId) {
        this.dismissTaskNotifications(String(data.taskId)).catch((err) =>
          console.warn('[NotificationService] Failed to dismiss sibling task notifications:', err),
        );
      }

      if (handlers?.onResponse) {
        handlers.onResponse(response);
      }
    });

    return () => {
      this.removeNotificationListeners();
    };
  },

  /**
   * Dismiss all presented tray notifications belonging to a single taskId,
   * leaving notifications for all other tasks untouched.
   */
  async dismissTaskNotifications(taskId: string): Promise<void> {
    if (Platform.OS === 'web' || !taskId) return;
    try {
      const presented = await Notifications.getPresentedNotificationsAsync();
      const matching = presented.filter((item) => {
        const data = item.request.content.data as Record<string, any> | undefined;
        return data?.taskId !== undefined && String(data.taskId) === String(taskId);
      });
      await Promise.allSettled(
        matching.map((item) => Notifications.dismissNotificationAsync(item.request.identifier)),
      );
    } catch (err) {
      console.warn('[NotificationService] Error dismissing task notifications:', err);
    }
  },

  removeNotificationListeners() {
    if (_notificationListener) {
      Notifications.removeNotificationSubscription(_notificationListener);
      _notificationListener = null;
    }
    if (_responseListener) {
      Notifications.removeNotificationSubscription(_responseListener);
      _responseListener = null;
    }
  },

  async presentNotification(params: {
    title: string;
    body: string;
    data?: Record<string, any>;
  }): Promise<string | null> {
    if (!_notificationsEnabled) {
      return null;
    }

    try {
      return await Notifications.scheduleNotificationAsync({
        content: {
          title: params.title,
          body: params.body,
          data: params.data,
          sound: 'default',
        },
        trigger: null,
      });
    } catch (err) {
      console.warn('[NotificationService] Could not present notification:', err);
      return null;
    }
  },

  async cancelAllNotifications(): Promise<void> {
    try {
      await Notifications.cancelAllScheduledNotificationsAsync();
      await Notifications.dismissAllNotificationsAsync();
      await StorageService.clearAllScheduledReminders();
    } catch (err) {
      console.warn('[NotificationService] Error cancelling notifications:', err);
    }
  },
};
