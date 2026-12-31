import { create } from 'zustand';
import { INITIAL_TASKS, INITIAL_CHAT_MESSAGES, MOCK_CONTACTS, Contact } from '../services/mockData';
import { TaskItem } from '../components/tasks/TaskRowCard';
import { ChatMessage } from '../components/chat/ChatBubble';
import { TaskStatus } from '../components/common/StatusBadge';
import { api } from '../services/apiClient';
import { CryptoService } from '../services/cryptoService';
import { StorageService, type ThemePreference } from '../services/storageService';
import { NotificationService } from '../services/notificationService';
import { Platform } from 'react-native';
import { syncUserData, flushPendingMutations } from '../services/syncService';
import { clearTaskPhotoMemoryCache } from '../services/encryptedMediaService';
import { clearChatAttachmentMemoryCache } from '../services/chatAttachment';
import { MAX_AVATAR_BYTES, normalizeAvatarMimeType } from '../utils/avatar';
import type { ReminderFilter, ReminderSegment } from '../utils/reminders';

export type AppScreen =
  | 'Splash'
  | 'Welcome'
  | 'PhoneEntry'
  | 'OtpVerification'
  | 'ProfileSetup'
  | 'TaskList'
  | 'TaskDetail'
  | 'CreateTask'
  | 'WebInvite'
  | 'Profile'
  | 'About'
  | 'EncryptionDetails'
  | 'Activity'
  | 'Requests';

export interface ReminderRequest {
  createdAt?: string;
  id: string;
  senderName: string;
  senderId?: number;
  senderPhone: string;
  senderInitials: string;
  taskTitle: string;
  taskDetails: string;
  taskDueDate: string;
  taskPriority: 'High' | 'Medium' | 'Low';
  requestedAt: string;
}

export interface UserProfile {
  id: number;
  phoneNumber: string;
  name: string | null;
  avatarUrl: string | null;
  publicKey: string;
}

interface AppState {
  // Navigation & Network
  currentScreen: AppScreen;
  isOffline: boolean;
  setOffline: (offline: boolean) => void;
  createTaskDate?: Date;
  navigateTo: (screen: AppScreen, createTaskDate?: Date) => void;

  // Remote App Control & Maintenance
  appControl: {
    isMaintenance: boolean;
    maintenanceTitle: string;
    maintenanceMessage: string;
    isForceUpdate: boolean;
    updateTitle: string;
    updateMessage: string;
    storeUrl: string;
  } | null;
  checkAppControl: () => Promise<void>;

  // Auth Flow & E2EE Identity
  authToken: string | null;
  currentUser: UserProfile | null;
  isLoadingAuth: boolean;
  phoneNumber: string;
  phoneError: string;
  setPhoneNumber: (num: string) => void;
  setPhoneError: (err: string) => void;

  otpCode: string;
  otpSessionId: string | null;
  otpError: boolean;
  resendCountdown: number;
  setOtpCode: (code: string) => void;
  setOtpError: (err: boolean) => void;
  decrementCountdown: () => void;
  resetCountdown: () => void;

  sendOtp: (phone: string) => Promise<boolean>;
  verifyOtp: (code: string) => Promise<{ success: boolean; isNewUser: boolean }>;

  profileName: string;
  profilePhoto: string | null;
  publicKeyFingerprint: string;
  notificationsEnabled: boolean;
  themePreference: ThemePreference;
  defaultRemindBefore: string;
  fcmToken: string | null;
  setProfileName: (name: string) => void;
  setProfilePhoto: (photo: string | null) => void;
  uploadProfilePhoto: (localUri: string, mimeType?: string | null) => Promise<{ ok: boolean; error?: string }>;
  removeProfilePhoto: () => Promise<boolean>;
  setThemePreference: (pref: ThemePreference) => void;
  setDefaultRemindBefore: (value: string) => void;
  saveProfile: (name: string) => Promise<boolean>;
  toggleNotifications: () => void;
  registerPushToken: () => Promise<void>;
  fetchIdentityFingerprint: () => Promise<void>;
  initSession: () => Promise<void>;
  restoreBackgroundSession: () => Promise<boolean>;
  syncData: (retryRejected?: boolean) => Promise<void>;
  uploadPendingChanges: (retryRejected?: boolean) => Promise<void>;
  isSyncing: boolean;
  syncError: string | null;
  logout: () => void;
  deleteAccount: () => Promise<void>;

  // Dashboard & Task List
  reminderSegment: ReminderSegment;
  selectedFilter: ReminderFilter;
  setReminderSegment: (segment: ReminderSegment) => void;
  setSelectedFilter: (filter: ReminderFilter) => void;
  selectedPersonKey: string | null;
  setSelectedPersonKey: (key: string | null) => void;

  tasks: TaskItem[];
  activeTaskId: string | null;
  selectTask: (taskId: string) => void;
  addTask: (task: Omit<TaskItem, 'id'> & { id?: string }, payload?: Parameters<typeof api.createTask>[0]) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  receiveAssignedTask: (task: TaskItem) => void;
  updateTaskStatus: (taskId: string, newStatus: TaskStatus) => void;
  snoozeTask: (taskId: string, targetDate: Date) => void;
  updateTaskDeliveryStatus: (taskId: string, status: 'sent' | 'delivered' | 'notified' | 'opened') => void;

  // Incoming Task Toast
  incomingTaskToast: { visible: boolean; task: TaskItem | null };
  showIncomingTaskToast: (task: TaskItem) => void;
  dismissIncomingTaskToast: () => void;

  // Chat Thread
  chatMessages: Record<string, ChatMessage[]>;
  receiveChatMessage: (taskId: string, update: ChatMessage | string) => Promise<void>;
  retryChatMessage: (taskId: string, messageId: string) => void;

  // Contacts
  contacts: Contact[];
  selectedContact: Contact | null;
  setSelectedContact: (contact: Contact | null) => void;
  updateContactsRegistration: (matches: Record<string, { id: number; name: string | null; avatarUrl: string | null; publicKey: string }>) => void;

  // Reminder Requests
  pendingRequests: ReminderRequest[];
  respondToSyncedRequest: (requestId: string, action: 'accept' | 'decline' | 'block') => void;
  approveRequest: (requestId: string) => void;
  declineRequest: (requestId: string) => void;
  blockRequest: (requestId: string) => void;

  // Banners & Modals
  showIncomingBanner: boolean;
  showNotificationBanner: boolean;
  showIncomingModal: boolean;
  showBlockModal: boolean;
  showImageViewer: boolean;
  activeImageUri: string | null;

  dismissIncomingBanner: () => void;
  dismissNotificationBanner: () => void;
  openIncomingModal: () => void;
  closeIncomingModal: () => void;
  openBlockModal: () => void;
  closeBlockModal: () => void;
  openImageViewer: (uri?: string) => void;
  closeImageViewer: () => void;

  // Web Invite State
  webInviteState: 'task-waiting' | 'link-expired';
  toggleWebInviteState: () => void;
}

let syncInFlight: Promise<void> | null = null;
let syncOwnerToken: string | null = null;
let syncOwnerGeneration = -1;
let pendingDownload = false;
let pendingUpload = false;
let retryPendingRejected = false;

export const useAppStore = create<AppState>((set, get) => ({
  // Navigation & Network
  currentScreen: 'Welcome',
  isOffline: false,
  setOffline: (offline) => {
    const wasOffline = get().isOffline;
    set({ isOffline: offline });
    if (wasOffline && !offline) get().uploadPendingChanges().catch(() => {});
  },
  navigateTo: (screen, createTaskDate) => set({ currentScreen: screen, createTaskDate }),

  // Remote App Control & Maintenance
  appControl: null,
  checkAppControl: async () => {
    try {
      const platform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
      const result = await api.checkAppControl(platform, '1.0.0');
      if (result?.success && result?.data) {
        const data = result.data;
        set({
          appControl: {
            isMaintenance: Boolean(data.maintenance?.active),
            maintenanceTitle: data.maintenance?.title || '',
            maintenanceMessage: data.maintenance?.message || '',
            isForceUpdate: data.update?.type === 'force_update',
            updateTitle: data.update?.title || '',
            updateMessage: data.update?.message || '',
            storeUrl: data.update?.store_url || '',
          },
        });
      }
    } catch (err) {
      console.warn('App control check failed, using cached defaults:', err);
    }
  },

  // Auth Flow & E2EE Keys
  authToken: null,
  currentUser: null,
  isLoadingAuth: false,
  phoneNumber: '',
  phoneError: '',
  setPhoneNumber: (num) => {
    set({ phoneNumber: num, phoneError: '' });
    StorageService.saveSession({ phoneNumber: num });
  },
  setPhoneError: (err) => set({ phoneError: err }),

  otpCode: '',
  otpSessionId: null,
  otpError: false,
  resendCountdown: 300,
  setOtpCode: (code) => set({ otpCode: code, otpError: false }),
  setOtpError: (err) => set({ otpError: err }),
  decrementCountdown: () =>
    set((state) => ({
      resendCountdown: Math.max(0, state.resendCountdown - 1),
    })),
  resetCountdown: () => set({ resendCountdown: 300, otpError: false }),

  sendOtp: async (phone: string) => {
    const formatted = phone.startsWith('+') ? phone : `+92${phone.replace(/^0/, '')}`;
    const idempotencyKey = `otp:${formatted}:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
    set({ phoneNumber: formatted, isLoadingAuth: true, phoneError: '' });
    StorageService.saveSession({ phoneNumber: formatted });
    try {
      const res = await api.sendOtp(formatted, idempotencyKey);
      const sessionId = res?.data?.otpSessionId || null;
      if (res?.success) {
        set({
          phoneNumber: formatted,
          otpSessionId: sessionId,
          isLoadingAuth: false,
        });
        return true;
      } else {
        set({
          phoneNumber: formatted,
          ...(sessionId ? { otpSessionId: sessionId } : {}),
          isLoadingAuth: false,
        });
        return true;
      }
    } catch (err: any) {
      const retrySessionId = err?.response?.data?.data?.otpSessionId;
      set({
        phoneNumber: formatted,
        ...(retrySessionId ? { otpSessionId: retrySessionId } : {}),
        isLoadingAuth: false,
      });
      return true;
    }
  },

  verifyOtp: async (code: string) => {
    set({ isLoadingAuth: true, otpError: false });
    const { phoneNumber, otpSessionId } = get();
    try {
      // 1. Get or generate on-device Curve25519 E2EE Keypair
      const keypair = await CryptoService.getOrCreateIdentityKeypair();

      const platform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
      const res = await api.verifyOtp({
        phoneNumber,
        otpCode: code,
        ...(otpSessionId ? { otpSessionId } : {}),
        publicKey: keypair.publicKey,
        platform,
      });

      if (res?.success && res?.data) {
        const { token, user, isNewUser } = res.data;
        api.setToken(token);
        await StorageService.activateUser(Number(user.id));
        const [tasks, chatMessages, pendingRequests] = await Promise.all([
          StorageService.loadLocalTasks(), StorageService.loadLocalChats(), StorageService.loadLocalRequests(),
        ]);
        const userWithPhone = { ...user, phoneNumber: user.phoneNumber || phoneNumber };
        set({
          authToken: token,
          otpSessionId: null,
          tasks, chatMessages, pendingRequests,
          currentUser: userWithPhone,
          profileName: user.name || '',
          isLoadingAuth: false,
          otpError: false,
        });
        StorageService.saveSession({
          authToken: token,
          currentUser: userWithPhone,
          phoneNumber,
          profileName: user.name || '',
        });

        get().syncData(true).catch(() => {});
        // Trigger FCM sync on user login
        NotificationService.registerForPushNotifications({ forceSync: true }).then((t) => {
          if (t) set({ fcmToken: t });
        }).catch(() => {});

        return { success: true, isNewUser: Boolean(isNewUser) };
      } else if (typeof __DEV__ !== 'undefined' && __DEV__ && code === '123456') {
        // Dev fallback
        const mockUser = {
          id: 1,
          phoneNumber: phoneNumber || '+923012345678',
          name: null,
          avatarUrl: null,
          publicKey: keypair.publicKey,
        };
        set({
          authToken: 'dev_mock_token_2026',
          currentUser: mockUser,
          profileName: '',
          isLoadingAuth: false,
          otpError: false,
        });
        StorageService.saveSession({
          authToken: 'dev_mock_token_2026',
          currentUser: mockUser,
          phoneNumber,
          profileName: '',
        });
        return { success: true, isNewUser: true };
      } else {
        set({ otpError: true, isLoadingAuth: false });
        return { success: false, isNewUser: false };
      }
    } catch (err: any) {
      if (typeof __DEV__ !== 'undefined' && __DEV__ && code === '123456') {
        const mockUser = {
          id: 1,
          phoneNumber: phoneNumber || '+923012345678',
          name: null,
          avatarUrl: null,
          publicKey: 'mock_e2ee_key_123',
        };
        set({
          authToken: 'dev_mock_token_2026',
          currentUser: mockUser,
          profileName: '',
          isLoadingAuth: false,
          otpError: false,
        });
        StorageService.saveSession({
          authToken: 'dev_mock_token_2026',
          currentUser: mockUser,
          phoneNumber,
          profileName: '',
        });
        return { success: true, isNewUser: true };
      }
      set({ otpError: true, isLoadingAuth: false });
      return { success: false, isNewUser: false };
    }
  },

  profileName: '',
  profilePhoto: null,
  publicKeyFingerprint: 'e4a8 •••• 9f2b',
  notificationsEnabled: true,
  themePreference: 'system',
  defaultRemindBefore: '15 min',
  setProfileName: (name) => set({ profileName: name }),
  setProfilePhoto: (photo) => {
    const currentUser = get().currentUser;
    const updatedUser = currentUser ? { ...currentUser, avatarUrl: photo } : null;
    set({
      profilePhoto: photo,
      ...(updatedUser ? { currentUser: updatedUser } : {}),
    });
    StorageService.saveSession({
      profilePhoto: photo,
      ...(updatedUser ? { currentUser: updatedUser } : {}),
    });
  },
  uploadProfilePhoto: async (localUri, mimeType) => {
    const { authToken, currentUser, phoneNumber } = get();
    if (!authToken || authToken.startsWith('dev_mock_')) {
      get().setProfilePhoto(localUri);
      return { ok: true };
    }

    try {
      const fileResponse = await fetch(localUri);
      const blob = await fileResponse.blob();
      if (!blob || blob.size <= 0) {
        return { ok: false, error: 'Could not read the selected image.' };
      }
      if (blob.size > MAX_AVATAR_BYTES) {
        return { ok: false, error: 'Profile photo must be 5 MB or smaller.' };
      }

      const contentType = normalizeAvatarMimeType(mimeType || blob.type, localUri);
      const presignRes = await api.createAvatarUploadUrl(blob.size, contentType);
      const uploadData = presignRes?.data;
      if (!presignRes?.success || !uploadData?.uploadUrl || !uploadData?.avatarUrl) {
        return { ok: false, error: presignRes?.error || 'Could not start photo upload.' };
      }

      const uploadContentType = uploadData.headers?.['Content-Type'] || contentType;
      await api.uploadAvatarToPresignedUrl(uploadData.uploadUrl, blob, uploadContentType);

      const profileRes = await api.updateProfile({
        avatarUrl: uploadData.avatarUrl,
        avatarUploadProof: uploadData.uploadProof,
      });
      if (!profileRes?.success) {
        return { ok: false, error: profileRes?.error || 'Could not save profile photo.' };
      }

      const savedUrl: string = profileRes.data?.avatarUrl || uploadData.avatarUrl;
      const updatedUser = currentUser
        ? { ...currentUser, avatarUrl: savedUrl, phoneNumber: currentUser.phoneNumber || phoneNumber }
        : profileRes.data || null;

      set({
        profilePhoto: savedUrl,
        ...(updatedUser ? { currentUser: updatedUser } : {}),
      });
      StorageService.saveSession({
        profilePhoto: savedUrl,
        ...(updatedUser ? { currentUser: updatedUser } : {}),
      });
      return { ok: true };
    } catch (err: any) {
      const msg = err?.response?.data?.error || 'Could not upload profile photo. Please try again.';
      return { ok: false, error: msg };
    }
  },
  removeProfilePhoto: async () => {
    const { authToken, currentUser, phoneNumber } = get();
    if (!authToken || authToken.startsWith('dev_mock_')) {
      get().setProfilePhoto(null);
      return true;
    }

    try {
      const res = await api.deleteAvatar();
      if (!res?.success) return false;
      const updatedUser = currentUser
        ? { ...currentUser, avatarUrl: null, phoneNumber: currentUser.phoneNumber || phoneNumber }
        : res.data || null;
      set({
        profilePhoto: null,
        ...(updatedUser ? { currentUser: updatedUser } : {}),
      });
      StorageService.saveSession({
        profilePhoto: null,
        ...(updatedUser ? { currentUser: updatedUser } : {}),
      });
      return true;
    } catch {
      return false;
    }
  },
  setThemePreference: (themePreference) => {
    set({ themePreference });
    StorageService.saveSession({ themePreference });
  },
  setDefaultRemindBefore: (defaultRemindBefore) => {
    set({ defaultRemindBefore });
    StorageService.saveSession({ defaultRemindBefore });
  },

  fcmToken: null,

  registerPushToken: async () => {
    try {
      const token = await NotificationService.registerForPushNotifications();
      if (token) {
        set({ fcmToken: token });
      }
    } catch (e) {
      console.warn('registerPushToken error:', e);
    }
  },

  toggleNotifications: () => {
    const next = !get().notificationsEnabled;
    set({ notificationsEnabled: next });
    NotificationService.setNotificationsEnabled(next);
    StorageService.saveSession({ notificationsEnabled: next });
    if (!next) {
      NotificationService.cancelAllNotifications();
    } else {
      // Restore push sync AND reschedule alarms for upcoming tasks.
      NotificationService.registerForPushNotifications({ forceSync: true }).then((token) => {
        if (token) set({ fcmToken: token });
      }).catch(() => {});
      NotificationService.reconcileScheduledReminders(get().tasks).catch(() => {});
    }
  },

  fetchIdentityFingerprint: async () => {
    try {
      const keypair = await CryptoService.getOrCreateIdentityKeypair();
      if (keypair.publicKey) {
        const raw = keypair.publicKey;
        const formatted = `${raw.slice(0, 4)} •••• ${raw.slice(-4)}`;
        set({ publicKeyFingerprint: formatted });
      }
    } catch {
      // fallback to cached
    }
  },

  isSyncing: false,
  syncError: null,
  // Downloads are explicitly requested by login, push, or manual refresh only.
  syncData: (retryRejected = false) => requestSync(true, retryRejected),
  uploadPendingChanges: (retryRejected = false) => requestSync(false, retryRejected),

  // Restore only credentials and account scope: headless execution must not navigate,
  // request permissions, register tokens, or generate identity keys.
  restoreBackgroundSession: async () => {
    if (get().authToken && get().currentUser && StorageService.isActiveUser(get().currentUser!.id)) return true;
    const generation = StorageService.getAccountGeneration();
    const session = await StorageService.loadSession();
    if (generation !== StorageService.getAccountGeneration() || !session?.authToken ||
        session.authToken.startsWith('dev_mock_') || !session.currentUser?.id) return false;
    api.setToken(session.authToken);
    await StorageService.activateUser(Number(session.currentUser.id));
    if (!StorageService.isActiveUser(Number(session.currentUser.id))) return false;
    const ownerGeneration = StorageService.getAccountGeneration();
    const [tasks, chatMessages, pendingRequests] = await Promise.all([
      StorageService.loadLocalTasks(), StorageService.loadLocalChats(), StorageService.loadLocalRequests(),
    ]);
    if (ownerGeneration !== StorageService.getAccountGeneration() ||
        !StorageService.isActiveUser(Number(session.currentUser.id))) return false;
    NotificationService.setNotificationsEnabled(session.notificationsEnabled !== false);
    set({ authToken: session.authToken, currentUser: session.currentUser,
      notificationsEnabled: session.notificationsEnabled !== false, tasks, chatMessages, pendingRequests });
    return true;
  },

  initSession: async () => {
    try {
      const session = await StorageService.loadSession();
      if (session) {
        if (session.authToken) {
          api.setToken(session.authToken);
        }
        const notifEnabled =
          session.notificationsEnabled !== undefined ? session.notificationsEnabled : true;
        NotificationService.setNotificationsEnabled(notifEnabled);
        set((state) => ({
          authToken: session.authToken !== undefined ? session.authToken : state.authToken,
          currentScreen: state.currentScreen === 'Welcome' || state.currentScreen === 'Splash'
            ? session.authToken ? 'TaskList' : 'Welcome'
            : state.currentScreen,
          phoneNumber: session.phoneNumber || state.phoneNumber,
          profileName: session.profileName || state.profileName,
          profilePhoto: session.profilePhoto !== undefined
            ? session.profilePhoto
            : session.currentUser?.avatarUrl ?? state.profilePhoto,
          themePreference: session.themePreference || state.themePreference,
          defaultRemindBefore: session.defaultRemindBefore || state.defaultRemindBefore,
          currentUser: session.currentUser || (session.phoneNumber ? {
            id: 1,
            phoneNumber: session.phoneNumber,
            name: session.profileName || state.profileName,
            avatarUrl: session.profilePhoto ?? null,
            publicKey: 'identity_key',
          } : state.currentUser),
          notificationsEnabled: notifEnabled,
          fcmToken: session.fcmToken || null,
        }));

      }

      if (session?.authToken && !session.authToken.startsWith('dev_mock_') && session.currentUser?.id) {
        await StorageService.activateUser(Number(session.currentUser.id));
        if (session.notificationsEnabled !== false) {
          NotificationService.registerForPushNotifications().then(token => {
            if (token && get().authToken === session.authToken) set({ fcmToken: token });
          }).catch(() => {});
        }
        const [tasks, chatMessages, pendingRequests] = await Promise.all([
          StorageService.loadLocalTasks(), StorageService.loadLocalChats(), StorageService.loadLocalRequests(),
        ]);
        set({ tasks, chatMessages, pendingRequests });
        await NotificationService.reconcileScheduledReminders(tasks);
        NotificationService.reconcileDueAlarms(tasks).catch(() => {});
        get().uploadPendingChanges().catch(() => {});
      }
    } catch (e) {
      console.warn('initSession error:', e);
    }
  },

  deleteAccount: async () => {
    const token = get().authToken;
    if (token && !token.startsWith('dev_mock_')) {
      await api.deleteAccount();
    }
    get().logout();
  },

  logout: () => {
    api.setToken(null);
    clearTaskPhotoMemoryCache();
    clearChatAttachmentMemoryCache();
    pendingDownload = false;
    pendingUpload = false;
    retryPendingRejected = false;
    NotificationService.cancelAllNotifications().catch(() => {});
    StorageService.clearAllLocalData().catch(() => {});
    set({
      authToken: null,
      currentUser: null,
      phoneNumber: '',
      profileName: '',
      profilePhoto: null,
      tasks: INITIAL_TASKS,
      showImageViewer: false, activeImageUri: null,
      selectedPersonKey: null,
      selectedFilter: 'All',
      reminderSegment: 'All',
      currentScreen: 'Welcome',
      isSyncing: false, syncError: null, chatMessages: INITIAL_CHAT_MESSAGES, pendingRequests: [],
    });
  },

  saveProfile: async (name: string) => {
    const {
      phoneNumber,
      profileName: previousName,
      currentUser: previousUser,
      profilePhoto,
    } = get();
    const updatedUser = previousUser
      ? { ...previousUser, name, phoneNumber: previousUser.phoneNumber || phoneNumber }
      : {
          id: 1,
          phoneNumber: phoneNumber,
          name,
          avatarUrl: profilePhoto,
          publicKey: 'identity_key',
        };

    set({ isLoadingAuth: true });
    try {
      const res = await api.updateProfile({ name });
      if (!res?.success) {
        set({ isLoadingAuth: false });
        return false;
      }
      set({
        profileName: name,
        currentUser: updatedUser,
        isLoadingAuth: false,
      });
      StorageService.saveSession({
        profileName: name,
        currentUser: updatedUser,
        phoneNumber,
      });
      return true;
    } catch {
      set({
        profileName: previousName,
        currentUser: previousUser,
        isLoadingAuth: false,
      });
      return false;
    }
  },

  // Dashboard & Task List
  reminderSegment: 'All',
  selectedFilter: 'All',
  selectedPersonKey: null,
  setSelectedPersonKey: (key) => set({ selectedPersonKey: key }),
  setReminderSegment: (reminderSegment) => set({ reminderSegment }),
  setSelectedFilter: (filter) => set({ selectedFilter: filter }),

  tasks: INITIAL_TASKS,
  activeTaskId: 'task-1',
  selectTask: (taskId) => {
    const { tasks, currentUser, profileName } = get();
    const targetTask = tasks.find((t) => t.id === taskId);
    if (targetTask && !targetTask.isCreatedByMe) {
      // Receiver opening the task flips read status to 'opened'
      StorageService.savePendingAck(taskId, 'opened').then(() => NotificationService.flushPendingAcks()).catch(console.warn);
      get().updateTaskDeliveryStatus(taskId, 'opened');
    }
    set({ activeTaskId: taskId, currentScreen: 'TaskDetail' });
  },

  addTask: async (newTaskData, payload) => {
    const generation = StorageService.getAccountGeneration();
    const newId = newTaskData.id || `task-${Date.now()}`;
    const newTask: TaskItem = { ...newTaskData, id: newId, deliveryStatus: 'sent' };
    if (payload && get().authToken && !get().authToken?.startsWith('dev_mock_')) {
      await StorageService.enqueueMutation({ id: `create:${newId}`, kind: 'createTask', entityId: newId,
        payload: { ...payload, id: newId } }, newTask);
    } else await StorageService.upsertLocalTask(newTask);
    if (generation !== StorageService.getAccountGeneration()) return;
    set((state) => ({ tasks: [newTask, ...state.tasks.filter((task) => task.id !== newId)],
      activeTaskId: newId, currentScreen: 'TaskList', reminderSegment: 'All',
      selectedFilter: 'All', selectedPersonKey: null }));
    NotificationService.scheduleTaskReminders(newTask).catch(() => {});
    get().uploadPendingChanges().catch(() => {});
  },

  deleteTask: async (taskId) => {
    const task = get().tasks.find((item) => item.id === taskId);
    if (!task) return;
    const mediaObjectIds = [task.attachmentObjectId, task.audioObjectId].filter(
      (value): value is string => Boolean(value),
    );
    const token = get().authToken;
    if (token && !token.startsWith('dev_mock_')) {
      await api.deleteTask(taskId, mediaObjectIds);
    }
    await StorageService.removeLocalTask(taskId);
    await NotificationService.cancelTaskReminders(taskId);
    set((state) => {
      const nextChats = { ...state.chatMessages };
      delete nextChats[taskId];
      return {
        tasks: state.tasks.filter((item) => item.id !== taskId),
        chatMessages: nextChats,
        activeTaskId: state.activeTaskId === taskId ? null : state.activeTaskId,
        currentScreen: state.activeTaskId === taskId ? 'TaskList' : state.currentScreen,
      };
    });
  },

  receiveAssignedTask: (task) => {
    const generation = StorageService.getAccountGeneration();
    StorageService.loadLocalTasks().then((tasks) => {
      if (generation !== StorageService.getAccountGeneration()) return;
      set({ tasks, incomingTaskToast: { visible: true, task } });
    }).catch(console.warn);
  },

  snoozeTask: (taskId, targetDate) => {
    const generation = StorageService.getAccountGeneration();
    const existing = get().tasks.find((task) => task.id === taskId);
    if (!existing) return;
    const dueAt = targetDate.toISOString();
    const dueDateText = targetDate.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
    const updated: TaskItem = {
      ...existing,
      dueAt,
      dueDateText,
      status: 'Upcoming',
      completedAt: undefined,
    };
    StorageService.upsertLocalTask(updated).then(async () => {
      if (generation !== StorageService.getAccountGeneration()) return;
      const tasks = await StorageService.loadLocalTasks();
      if (generation !== StorageService.getAccountGeneration()) return;
      set({ tasks });
      NotificationService.scheduleTaskReminders(updated).catch(() => {});
    }).catch((err) => console.warn('[useAppStore] snoozeTask failed:', err));
  },

  updateTaskStatus: (taskId, newStatus) => {
    const generation = StorageService.getAccountGeneration();
    const existing = get().tasks.find((task) => task.id === taskId);
    if (!existing) return;
    const statusMap: Partial<Record<TaskStatus, 'upcoming' | 'pending' | 'done_pending_confirmation' | 'completed' | 'cancelled' | 'declined'>> = {
      Upcoming: 'upcoming', Pending: 'pending', 'Done, pending confirmation': 'done_pending_confirmation',
      Completed: 'completed', Cancelled: 'cancelled', Declined: 'declined',
    };
    const isDone = newStatus === 'Completed' || newStatus === 'Cancelled';
    const task = { ...existing, status: newStatus, completedAt: isDone ? new Date().toISOString() : undefined };
    const status = statusMap[newStatus];
    const save = status && get().authToken && !get().authToken?.startsWith('dev_mock_')
      ? StorageService.enqueueMutation({ id: `status:${taskId}:${Date.now()}:${Math.random()}`, kind: 'status',
          entityId: taskId, payload: { status } }, task)
      : StorageService.upsertLocalTask(task);
    save.then(async () => {
      if (generation !== StorageService.getAccountGeneration()) return;
      const tasks = await StorageService.loadLocalTasks();
      if (generation !== StorageService.getAccountGeneration()) return;
      set({ tasks });
      const current = tasks.find((item) => item.id === taskId);
      if (!current || current.status !== 'Upcoming') NotificationService.cancelTaskReminders(taskId).catch(() => {});
      else NotificationService.scheduleTaskReminders(current).catch(() => {});
      get().uploadPendingChanges().catch(() => {});
    }).catch((error) => {
      if (generation === StorageService.getAccountGeneration()) set({ syncError: 'Could not save this change. Please try again.' });
      console.warn(error);
    });
  },

  updateTaskDeliveryStatus: (taskId, newDeliveryStatus) => {
    const generation = StorageService.getAccountGeneration();
    StorageService.updateLocalTaskDelivery(taskId, newDeliveryStatus).then((tasks) => {
      if (generation === StorageService.getAccountGeneration()) set({ tasks });
    }).catch(console.warn);
  },

  // Incoming Task Toast
  incomingTaskToast: { visible: false, task: null },
  showIncomingTaskToast: (task) => set({ incomingTaskToast: { visible: true, task } }),
  dismissIncomingTaskToast: () => set({ incomingTaskToast: { visible: false, task: null } }),

  // Chat Thread
  chatMessages: INITIAL_CHAT_MESSAGES,
  receiveChatMessage: async (taskId, update) => {
    const generation = StorageService.getAccountGeneration();
    const thread = await StorageService.saveChatUpdate(taskId, update);
    if (generation !== StorageService.getAccountGeneration()) return;
    set(state => ({ chatMessages: { ...state.chatMessages, [taskId]: thread } }));
    if (typeof update !== 'string' && !update.isMe && update.type !== 'system') {
      await NotificationService.flushPendingAcks();
    }
  },

  retryChatMessage: (taskId, messageId) =>
    set((state) => {
      const existing = state.chatMessages[taskId] || [];
      const updated = existing.map((msg) =>
        msg.id === messageId ? { ...msg, status: 'sent' as const } : msg
      );
      return {
        chatMessages: {
          ...state.chatMessages,
          [taskId]: updated,
        },
      };
    }),

  // Contacts
  contacts: MOCK_CONTACTS,
  selectedContact: null,
  setSelectedContact: (contact) => set({ selectedContact: contact }),
  updateContactsRegistration: (matches) => {
    set((state) => {
      const normalize = (p: string) => p.replace(/[^\d+]/g, '');
      const normalizedMatches: Record<string, { id: number; name: string | null; avatarUrl: string | null; publicKey: string }> = {};
      for (const [phone, data] of Object.entries(matches || {})) {
        normalizedMatches[normalize(phone)] = data;
      }

      const updatedContacts = state.contacts.map((c) => {
        const normPhone = normalize(c.phone);
        const match = normalizedMatches[normPhone];
        if (match) {
          return {
            ...c,
            isRegistered: true,
            name: match.name || c.name,
            avatarUrl: match.avatarUrl || undefined,
            publicKey: match.publicKey,
          };
        }
        return {
          ...c,
          isRegistered: false,
        };
      });

      return { contacts: updatedContacts };
    });
  },

  // Reminder Requests
  pendingRequests: [],

  respondToSyncedRequest: (requestId, action) => {
    const request = get().pendingRequests.find((item) => item.id === requestId);
    if (!request?.senderId) return;
    const generation = StorageService.getAccountGeneration();
    StorageService.enqueueMutation({ id: `contact:${requestId}:${Date.now()}`, kind: 'contact', entityId: requestId,
      payload: { senderId: request.senderId, action } }).then(() => {
      if (generation !== StorageService.getAccountGeneration()) return;
      set((state) => ({ pendingRequests: state.pendingRequests.filter((item) => item.id !== requestId), showIncomingBanner: false }));
      get().uploadPendingChanges().catch(() => {});
    }).catch(() => set({ syncError: 'Could not save this response. Please try again.' }));
  },

  approveRequest: (requestId: string) =>
    set((state) => {
      const targetReq = state.pendingRequests.find((r) => r.id === requestId);
      if (!targetReq) return state;
      if (targetReq.senderId) { get().respondToSyncedRequest(requestId, 'accept'); return state; }

      // Add to active tasks assigned to me
      const newTask: TaskItem = {
        id: `task-${Date.now()}`,
        title: targetReq.taskTitle,
        assignerName: targetReq.senderName,
        assignerInitials: targetReq.senderInitials,
        assignerPhone: targetReq.senderPhone,
        assigneeName: state.profileName || 'Me',
        assigneeInitials: 'SA',
        assigneePhone: state.currentUser?.phoneNumber || state.phoneNumber || undefined,
        isCreatedByMe: false,
        dueDateText: targetReq.taskDueDate,
        note: targetReq.taskDetails,
        priority: targetReq.taskPriority,
        status: 'Upcoming',
        lastMessage: 'Reminder accepted and added to schedule.',
        lastMessageStatus: 'sent',
      };

      // Add to trusted contacts
      const newContact: Contact = {
        id: `c-${Date.now()}`,
        name: targetReq.senderName,
        phone: targetReq.senderPhone,
        initials: targetReq.senderInitials,
        isRegistered: true,
      };

      return {
        pendingRequests: state.pendingRequests.filter((r) => r.id !== requestId),
        tasks: [newTask, ...state.tasks],
        contacts: [newContact, ...state.contacts],
        showIncomingBanner: false,
      };
    }),

  declineRequest: (requestId) => {
    if (get().pendingRequests.find((item) => item.id === requestId)?.senderId) get().respondToSyncedRequest(requestId, 'decline');
    else set((state) => ({ pendingRequests: state.pendingRequests.filter((item) => item.id !== requestId), showIncomingBanner: false }));
  },
  blockRequest: (requestId) => {
    if (get().pendingRequests.find((item) => item.id === requestId)?.senderId) get().respondToSyncedRequest(requestId, 'block');
    else set((state) => ({ pendingRequests: state.pendingRequests.filter((item) => item.id !== requestId), showIncomingBanner: false }));
  },

  // Banners & Modals
  showIncomingBanner: true,
  showNotificationBanner: true,
  showIncomingModal: false,
  showBlockModal: false,
  showImageViewer: false,
  activeImageUri: null,

  dismissIncomingBanner: () => set({ showIncomingBanner: false }),
  dismissNotificationBanner: () => set({ showNotificationBanner: false }),
  openIncomingModal: () => set({ showIncomingModal: true }),
  closeIncomingModal: () => set({ showIncomingModal: false }),
  openBlockModal: () => set({ showBlockModal: true }),
  closeBlockModal: () => set({ showBlockModal: false }),
  openImageViewer: (uri = '') => set({ showImageViewer: true, activeImageUri: uri }),
  closeImageViewer: () => set({ showImageViewer: false, activeImageUri: null }),

  // Web Invite State
  webInviteState: 'task-waiting',
  toggleWebInviteState: () =>
    set((state) => ({
      webInviteState:
        state.webInviteState === 'task-waiting' ? 'link-expired' : 'task-waiting',
    })),
}));


/** One account-scoped worker serializes outgoing writes and incoming downloads.
 * A push arriving during upload queues a download for the next pass. */
async function requestSync(download: boolean, retryRejected: boolean): Promise<void> {
  const { currentUser, authToken } = useAppStore.getState();
  if (!currentUser || !authToken || authToken.startsWith('dev_mock_') || !StorageService.isActiveUser(currentUser.id)) return;
  const generation = StorageService.getAccountGeneration();
  const isCurrent = () => useAppStore.getState().authToken === authToken && StorageService.isActiveUser(currentUser.id)
    && generation === StorageService.getAccountGeneration();
  if (syncInFlight) {
    const sameOwner = syncOwnerToken === authToken && syncOwnerGeneration === generation;
    if (sameOwner) {
      pendingUpload = true;
      pendingDownload ||= download;
      retryPendingRejected ||= retryRejected;
    }
    await syncInFlight;
    if (!sameOwner && isCurrent()) await requestSync(download, retryRejected);
    return;
  }
  pendingDownload = download;
  pendingUpload = true;
  retryPendingRejected = retryRejected;
  syncOwnerToken = authToken;
  syncOwnerGeneration = generation;
  useAppStore.setState({ isSyncing: true, syncError: null });
  const work = (async () => {
    try {
      while (pendingUpload && isCurrent()) {
        const fetchChanges = pendingDownload, retry = retryPendingRejected;
        pendingUpload = false;
        pendingDownload = false;
        retryPendingRejected = false;
        try {
          let uploadFailed = false;
          try { uploadFailed = await flushPendingMutations(isCurrent, retry); }
          catch (error) { uploadFailed = true; console.warn('[Sync] Pending changes retained for retry:', error); }
          if (!isCurrent()) return;
          await NotificationService.flushPendingAcks();
          if (!isCurrent()) return;
          if (fetchChanges) {
            await syncUserData(currentUser, isCurrent, (data, resumedStatuses) => {
              if (!isCurrent()) return;
              useAppStore.setState(data);
              if (resumedStatuses) pendingUpload = true;
            });
          }
          if (!isCurrent()) return;
          useAppStore.setState({ syncError: uploadFailed ? 'Some changes are waiting to send. Pull down to retry.' : null });
          await NotificationService.reconcileScheduledReminders(useAppStore.getState().tasks);
          if (isCurrent()) await NotificationService.flushPendingAcks();
        } catch (error) {
          if (isCurrent()) {
            useAppStore.setState({ syncError: fetchChanges ? 'Could not refresh. Your saved reminders are still available.'
              : 'Some changes are waiting to send. Pull down to retry.' });
            console.warn('[Sync] Pass failed; saved data and pending writes retained:', error);
          }
          // Only a separate request already queued during this pass is attempted next.
          // A failed pass is never automatically requeued into an endless retry loop.
        }
      }
    } finally {
      if (isCurrent()) useAppStore.setState({ isSyncing: false });
    }
  })();
  syncInFlight = work;
  await work;
  if (syncInFlight === work) syncInFlight = null;
}
