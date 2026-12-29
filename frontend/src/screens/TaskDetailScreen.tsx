import React, { useState, useRef, useEffect } from 'react';
import {
  SafeAreaView,
  AppState,
  ScrollView,
  Modal,
  Pressable,
  View,
  Text,
  StyleSheet,
  FlatList,
  Image,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  Keyboard,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../store/useAppStore';
import { typography, spacing, radius, shadows } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { StatusBadge } from '../components/common/StatusBadge';
import { PriorityTag } from '../components/common/PriorityTag';
import { ChatBubble, ChatMessage } from '../components/chat/ChatBubble';
import { PhotoPickerModal } from '../components/common/PhotoPickerModal';
import {
  encodeFileAttachment,
  pickDocumentAttachment,
  pickImageAttachment,
  uploadAndCacheChatAttachment,
  type PickedAttachment,
} from '../services/chatAttachment';
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { encodeReply, quoteMessage, type ReplyQuote } from '../utils/chatReply';
import { Avatar } from '../components/common/Avatar';
import { DateTimePickerModal } from '../components/common/DateTimePickerModal';
import { ModalShell } from '../components/common/ModalShell';
import { dueTimestamp, reminderCountdown, reminderDirection, reminderDueLabel } from '../utils/reminders';
import { readableReminderOffset, uniqueReminderOffsets } from '../utils/intervalReminders';
import { Button } from '../components/common/Button';
import { AudioPlayer } from '../components/common/AudioPlayer';
import { useAppAlert } from '../components/common/AppAlert';
import { api } from '../services/apiClient';
import { TaskPhoto } from '../components/tasks/TaskPhoto';
import { ChatSocket, toChatMessage } from '../services/chatSocket';
import { processChatNotification } from '../services/backgroundNotifications';
import { CryptoService } from '../services/cryptoService';
import { VoiceComposer, VoiceClip } from '../components/chat/VoiceComposer';
import { uploadAndCacheVoiceReply } from '../services/voiceReply';
const wavesLight = require('../../assets/chat/waves-light.png');
const wavesDark = require('../../assets/chat/waves-dark.png');
import { StorageService } from '../services/storageService';
import { NotificationService } from '../services/notificationService';

interface TaskDetailScreenProps {
  onBack?: () => void;
}

export const TaskDetailScreen: React.FC<TaskDetailScreenProps> = ({ onBack }) => {
  const {
    tasks,
    activeTaskId,
    chatMessages,
    receiveChatMessage,
    deleteTask,
    authToken,
    currentUser,
    retryChatMessage,
    updateTaskStatus,
    snoozeTask,
    openImageViewer,
    navigateTo,
  } = useAppStore();

  const { colors, isDark } = useTheme();
  const [editingSchedule, setEditingSchedule] = useState<{ id: string; date: Date } | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const pendingPicker = useRef(false);
  const [showSchedule, setShowSchedule] = useState(false);
  const [menu, setMenu] = useState<'actions' | 'snooze' | null>(null);
  const [navHeight, setNavHeight] = useState(56);
  const [now, setNow] = useState(() => new Date());
  const [inputMessage, setInputMessage] = useState('');
  const inputRef = useRef<TextInput>(null);
  const [draftQuote, setDraftQuote] = useState<{ task: string; user: number; quote: ReplyQuote }>();
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumpRetries = useRef(0);
  const showAlert = useAppAlert();
  const sending = useRef(false);
  const [isOtherTyping, setIsOtherTyping] = useState(false);
  const [chatKeyReady, setChatKeyReady] = useState(false);
  const [showAttachSheet, setShowAttachSheet] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const flatListRef = useRef<FlatList>(null);
  const chatSocketRef = useRef<ChatSocket | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const taskKeyRef = useRef<Uint8Array | null>(null);

  const currentTask = tasks.find((t) => t.id === activeTaskId);
  const direction = currentTask && reminderDirection(currentTask, currentUser?.phoneNumber);
  const personal = direction === 'personal';
  const messages = currentTask ? (chatMessages[currentTask.id] || []) : [];
  const replyTo = draftQuote && draftQuote.task === activeTaskId && draftQuote.user === currentUser?.id
    ? draftQuote.quote : undefined;

  useEffect(() => {
    setDraftQuote(undefined);
    setEditingSchedule(null);
    pendingPicker.current = false;
    setShowSchedule(false);
    setHighlightedId(null);
    return () => {
      if (jumpTimer.current) clearTimeout(jumpTimer.current);
      if (highlightTimer.current) clearTimeout(highlightTimer.current);
    };
  }, [activeTaskId, currentUser?.id]);


  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = setInterval(refresh, 15_000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    return () => { clearInterval(timer); subscription.remove(); };
  }, []);

  useEffect(() => {
    if (!currentTask) return;

    let disposed = false;
    void CryptoService.loadTaskKey(currentTask.id).then((taskKey) => {
      if (disposed || !taskKey) return;
      taskKeyRef.current = taskKey;
      setChatKeyReady(true);
      const chatSocket = new ChatSocket(currentTask.id, currentUser?.id, taskKey, {
        onMessage: (message) => receiveChatMessage(currentTask.id, message),
        onDelivered: (id) => receiveChatMessage(currentTask.id, id),
        onNotify: processChatNotification,
        onTyping: setIsOtherTyping,
        onTaskDeleted: (deletedId) => {
          void (async () => {
            await StorageService.removeLocalTask(deletedId);
            await NotificationService.cancelTaskReminders(deletedId);
            useAppStore.setState((state) => {
              const nextChats = { ...state.chatMessages };
              delete nextChats[deletedId];
              return {
                tasks: state.tasks.filter((item) => item.id !== deletedId),
                chatMessages: nextChats,
                activeTaskId: state.activeTaskId === deletedId ? null : state.activeTaskId,
                currentScreen: state.activeTaskId === deletedId ? 'TaskList' : state.currentScreen,
              };
            });
          })().catch(() => {});
        },
      });
      chatSocketRef.current = chatSocket;
      chatSocket.connect();
    });

    return () => {
      disposed = true;
      chatSocketRef.current?.close();
      chatSocketRef.current = null;
      taskKeyRef.current = null;
      setChatKeyReady(false);
      setIsOtherTyping(false);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    };
  }, [currentTask?.id, authToken, currentUser?.id, receiveChatMessage]);

  useEffect(() => {
    if (!currentTask || !taskKeyRef.current || !currentUser) return;
    let cancelled = false;
    const taskId = currentTask.id;
    const loadMissingMessages = async () => {
      try {
        let after = await StorageService.loadChatCursor(taskId);
        let hasMore = true;
        let pages = 0;
        while (hasMore && !cancelled && pages < 10) {
          pages++;
          const result = await api.getTaskComments(taskId, after, 50);
          if (cancelled || !result?.success) return;
          const rows = Array.isArray(result.data?.comments) ? result.data.comments : [];
          if (!rows.length) return;
          const settled = await Promise.allSettled(
            rows.map((row: Record<string, any>) => toChatMessage(row, currentUser.id, taskKeyRef.current!)),
          );
          if (cancelled) return;
          const messages = settled
            .filter((item): item is PromiseFulfilledResult<ChatMessage> => item.status === 'fulfilled')
            .map((item) => item.value);
          const failedCount = settled.length - messages.length;
          if (failedCount > 0) {
            console.warn(`[Chat] Skipped ${failedCount} unreadable message(s) while syncing gap`);
          }
          const nextCursor = result.data?.cursor || after || '';
          const thread = await StorageService.mergeChatPage(taskId, messages, nextCursor);
          if (cancelled) return;
          useAppStore.setState((state) => ({
            chatMessages: { ...state.chatMessages, [taskId]: thread },
          }));
          if (!nextCursor || nextCursor === after) break;
          after = nextCursor;
          hasMore = Boolean(result.data?.hasMore);
        }
      } catch (error) {
        console.warn('[Chat] Could not fill message gap:', error);
      }
    };
    void loadMissingMessages();
    return () => { cancelled = true; };
  }, [currentTask?.id, currentUser?.id, chatKeyReady]);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => {
      flatListRef.current?.scrollToEnd({ animated: true });
    });
    return () => showSub.remove();
  }, []);

  useEffect(() => {
    // Keep an attached photo visible when opening a reminder with an existing thread.
    if (!messages.length || currentTask?.attachmentIv) return;
    const timer = setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
    return () => clearTimeout(timer);
  }, [messages.length, currentTask?.attachmentIv]);

  const handleGoBack = () => {
    if (onBack) {
      onBack();
    } else {
      navigateTo('TaskList');
    }
  };

  if (!currentTask) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.bgScreen }]}>
        <View style={styles.missingTask}>
          <Ionicons name="alert-circle-outline" size={36} color={colors.textMuted} />
          <Text style={[styles.missingTaskTitle, { color: colors.textPrimary }]}>Reminder unavailable</Text>
          <Text style={[styles.missingTaskText, { color: colors.textSecondary }]}>This reminder is no longer available.</Text>
          <TouchableOpacity onPress={handleGoBack} style={styles.missingTaskButton} accessibilityRole="button" accessibilityLabel="Go back to reminders">
            <Text style={[styles.missingTaskButtonText, { color: colors.primary }]}>Back to reminders</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const quoteAuthor = (quote: ReplyQuote) => quote.senderId === String(currentUser?.id)
    ? 'You' : currentTask.isCreatedByMe ? currentTask.assigneeName : currentTask.assignerName;
  const startReply = (message: ChatMessage) => {
    if (!currentUser || sending.current) return;
    const quote = quoteMessage(message, currentUser.id);
    if (!quote) return;
    setDraftQuote({ task: currentTask.id, user: currentUser.id, quote });
    inputRef.current?.focus();
  };
  const triggerHighlight = (id: string) => {
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    setHighlightedId(null);
    requestAnimationFrame(() => {
      setHighlightedId(id);
      highlightTimer.current = setTimeout(() => setHighlightedId(null), 1400);
    });
  };
  const jumpToMessage = (id: string) => {
    if (jumpTimer.current) clearTimeout(jumpTimer.current);
    const index = messages.findIndex(message => message.id === id);
    if (index < 0) {
      showAlert({ icon: 'chatbubble-outline', title: 'Original message unavailable',
        message: 'This message isn’t in the chat history on this device.' });
      return;
    }
    jumpRetries.current = 0;
    flatListRef.current?.scrollToIndex({ index, viewPosition: 0.5 });
    triggerHighlight(id);
  };
  const sendFileReply = async (picked: PickedAttachment) => {
    if (uploadingAttachment || !currentUser || !currentTask) return;
    const taskKey = taskKeyRef.current;
    if (!taskKey) {
      showAlert({ icon: 'lock-closed-outline', title: 'File not sent', message: 'The encryption key for this reminder is unavailable.' });
      return;
    }
    const taskId = currentTask.id;
    const accountId = currentUser.id;
    setUploadingAttachment(true);
    try {
      const uploaded = await uploadAndCacheChatAttachment(accountId, taskId, picked, taskKey);
      const meta = {
        storage: 'r2' as const,
        objectId: uploaded.objectId,
        mediaIv: uploaded.mediaIv,
        fileName: picked.fileName,
        mimeType: picked.mimeType,
        size: uploaded.size,
        kind: picked.kind,
        replyTo,
      };
      const encryptedMeta = await CryptoService.encryptText(encodeFileAttachment(meta), taskKey);
      const msgType = picked.kind === 'image' ? 'image' : 'text';
      const messageId = Crypto.randomUUID();
      const result = await api.postComment(taskId, {
        id: messageId,
        messageType: msgType,
        encryptedContent: encryptedMeta.ciphertext,
        contentIv: encryptedMeta.iv,
        mediaObjectId: uploaded.objectId,
        mediaUploadProof: uploaded.uploadProof,
      });
      if (!result?.success || !result.data?.id) throw new Error('Attachment not saved');
      await receiveChatMessage(taskId, {
        id: result.data.id,
        senderId: String(accountId),
        senderInitials: '',
        isMe: true,
        type: msgType,
        content: meta.fileName,
        attachment: meta,
        replyTo,
        status: 'sent',
        createdAt: result.data.createdAt || new Date().toISOString(),
        timestamp: new Date(result.data.createdAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
      setDraftQuote(previous => previous === draftQuote ? undefined : previous);
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (error) {
      showAlert({ icon: 'alert-circle-outline', title: 'Couldn’t send file', message: (error as Error).message || 'Check your connection and try again.' });
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleChatTakePhoto = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        showAlert({ icon: 'camera-outline', title: 'Camera access needed', message: 'Allow camera access to send a photo.' });
        return;
      }
      const res = await ImagePicker.launchCameraAsync({ quality: 0.85 });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      await sendFileReply({
        uri: asset.uri,
        fileName: asset.fileName || `photo_${Date.now()}.jpg`,
        mimeType: asset.mimeType || 'image/jpeg',
        size: asset.fileSize || 0,
        kind: 'image',
      });
    } catch (error) {
      showAlert({ icon: 'camera-outline', title: 'Could not attach photo', message: (error as Error).message });
    }
  };

  const handleChatPickImage = async () => {
    try {
      const picked = await pickImageAttachment();
      if (picked) await sendFileReply(picked);
    } catch (error) {
      showAlert({ icon: 'images-outline', title: 'Could not attach photo', message: (error as Error).message });
    }
  };

  const handleChatPickDocument = async () => {
    try {
      const picked = await pickDocumentAttachment();
      if (picked) await sendFileReply(picked);
    } catch (error) {
      showAlert({ icon: 'document-outline', title: 'Could not attach document', message: (error as Error).message });
    }
  };

  const handleSend = async () => {
    const text = inputMessage.trim();
    if (!text || sending.current || !currentUser) return;
    const taskKey = taskKeyRef.current;
    if (!taskKey) {
      showAlert({ icon: 'lock-closed-outline', title: 'Message not sent', message: 'The encryption key for this reminder is unavailable.' });
      return;
    }
    sending.current = true;
    try {
      const encrypted = await CryptoService.encryptText(encodeReply(text, replyTo), taskKey);
      if (useAppStore.getState().authToken !== authToken || taskKeyRef.current !== taskKey) return;
      const messageId = Crypto.randomUUID();
      const payload = { id: messageId, messageType: 'text' as const, encryptedContent: encrypted.ciphertext, contentIv: encrypted.iv };
      if (!chatSocketRef.current?.sendMessage(payload)) {
        const result = await api.postComment(currentTask.id, payload);
        if (useAppStore.getState().authToken !== authToken) return;
        if (!result?.success || !result.data?.id) throw new Error('Comment not saved');
        await receiveChatMessage(currentTask.id, {
          id: result.data.id, senderId: String(currentUser.id), senderInitials: '', isMe: true,
          type: 'text', content: text, status: 'sent', replyTo,
          createdAt: result.data.createdAt || new Date().toISOString(),
          timestamp: new Date(result.data.createdAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        });
      }
      if (taskKeyRef.current !== taskKey) return;
      chatSocketRef.current?.setTyping(false);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      setInputMessage(value => value === inputMessage ? '' : value);
      setDraftQuote(previous => previous === draftQuote ? undefined : previous);
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
    } catch {
      showAlert({ icon: 'alert-circle-outline', title: 'Couldn’t confirm sending', message: 'Check your connection and try again.' });
    } finally {
      sending.current = false;
    }
  };

  const handleInputChange = (value: string) => {
    setInputMessage(value);
    chatSocketRef.current?.setTyping(value.trim().length > 0);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    if (value.trim()) {
      typingTimerRef.current = setTimeout(() => chatSocketRef.current?.setTyping(false), 2500);
    }
  };

  const sendVoiceReply = async (voiceReply: VoiceClip) => {
    if (sending.current || !currentUser) return false;
    const taskKey = taskKeyRef.current;
    if (!taskKey) {
      showAlert({ icon: 'lock-closed-outline', title: 'Message not sent', message: 'The encryption key for this reminder is unavailable.' });
      return;
    }
    const taskId = currentTask.id;
    const isCurrent = () => useAppStore.getState().authToken === authToken
      && useAppStore.getState().activeTaskId === taskId && taskKeyRef.current === taskKey;
    sending.current = true;
    try {
      const media = await uploadAndCacheVoiceReply(currentUser.id, taskId, voiceReply.uri, voiceReply.peaks, taskKey);
      if (!isCurrent()) return;
      const metadata = await CryptoService.encryptText(JSON.stringify({
        storage: 'r2', objectId: media.objectId, mediaIv: media.mediaIv, replyTo,
        format: media.format, peaks: voiceReply.peaks,
      }), taskKey);
      const messageId = Crypto.randomUUID();
      const result = await api.postComment(taskId, {
        id: messageId,
        messageType: 'voice', encryptedContent: metadata.ciphertext, contentIv: metadata.iv,
        voiceDurationSeconds: Math.max(1, Math.round(voiceReply.durationMs / 1000)),
        mediaObjectId: media.objectId, mediaUploadProof: media.uploadProof,
      });
      if (!isCurrent()) return;
      if (!result?.success || !result.data?.id) throw new Error('Voice reply not saved');
      await receiveChatMessage(taskId, {
        id: result.data.id, senderId: String(currentUser.id), senderInitials: '', isMe: true,
        type: 'voice', content: media.localRef, voiceDuration: voiceReply.durationText, status: 'sent', replyTo,
        createdAt: result.data.createdAt || new Date().toISOString(),
        timestamp: new Date(result.data.createdAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
      if (!isCurrent()) return;
      setDraftQuote(previous => previous === draftQuote ? undefined : previous);
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
      return true;
    } catch {
      if (isCurrent()) showAlert({ icon: 'alert-circle-outline', title: 'Voice note not sent', message: 'Check your connection and try again. Your recording is still available.' });
    } finally {
      sending.current = false;
    }
  };

  const active = currentTask.status === 'Upcoming' || currentTask.status === 'Pending';
  const due = dueTimestamp(currentTask);
  const overdue = active && due !== null && due < now.getTime();
  const outgoing = direction === 'outgoing';
  const audioUrl = (currentTask as { audioNoteUrl?: string }).audioNoteUrl || currentTask.audioNoteUri;
  const dueDate = due === null ? null : new Date(due);
  const dateLabel = dueDate?.toLocaleDateString(undefined, {
    month: 'short', day: 'numeric', ...(dueDate.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  }) ?? reminderDueLabel(currentTask, now);
  const timeLabel = dueDate?.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const canReschedule = currentTask.status === 'Upcoming' && !personal && !!dueDate && !!authToken && !authToken.startsWith('dev_mock_');
  const openPicker = () => {
    pendingPicker.current = false;
    if (canReschedule && dueDate) setEditingSchedule({ id: currentTask.id, date: dueDate });
  };
  const saveSchedule = async (_label: string, date: Date) => {
    if (!canReschedule || savingSchedule || editingSchedule?.id !== currentTask.id) return;
    if (editingSchedule.date.getTime() !== due) {
      showAlert({ icon: 'time-outline', title: 'Schedule changed', message: 'Review the latest schedule before editing again.' });
      return;
    }
    if (Math.floor(date.getTime() / 60000) === Math.floor(due / 60000)) return;
    setSavingSchedule(true);
    const isCurrent = () => useAppStore.getState().authToken === authToken;
    try {
      const result = await api.updateTaskFields(currentTask.id, { dueAt: date.toISOString() });
      if (!result?.success) throw new Error('Update rejected');
      if (!isCurrent()) return;
      await useAppStore.getState().syncData();
      const saved = useAppStore.getState().tasks.find(task => task.id === currentTask.id);
      if (isCurrent() && saved && dueTimestamp(saved) !== date.getTime()) {
        showAlert({ icon: 'time-outline', title: 'Schedule saved', message: 'Refresh your reminders to see the latest schedule.' });
      }
    } catch {
      if (isCurrent()) showAlert({ icon: 'alert-circle-outline', title: 'Couldn’t confirm the change',
        message: 'Check your connection and make sure this shared reminder is active and accepted. Refresh before trying again.' });
    } finally {
      setSavingSchedule(false);
    }
  };
  const awaitingConfirmation = currentTask.status === 'Done, pending confirmation';
  const canAct = active || awaitingConfirmation;
  const snoozeOptions = [
    { label: '15 minutes', minutes: 15 },
    { label: '1 hour', minutes: 60 },
    { label: 'Tomorrow at 9 AM', minutes: null },
  ];
  const snooze = (minutes: number | null) => {
    setMenu(null);
    const date = new Date();
    if (minutes === null) {
      date.setDate(date.getDate() + 1);
      date.setHours(9, 0, 0, 0);
    } else {
      date.setTime(date.getTime() + minutes * 60_000);
    }
    snoozeTask(currentTask.id, date);
    setNow(new Date());
  };

  const setStatus = (status: 'Upcoming' | 'Done, pending confirmation' | 'Completed') => {
    setMenu(null);
    updateTaskStatus(currentTask.id, status);
  };

  const confirmDelete = () => {
    setMenu(null);
    showAlert({
      icon: 'trash-outline',
      title: 'Delete reminder?',
      message: personal
        ? 'This reminder and its chat will be permanently deleted.'
        : 'This reminder and its chat will be permanently deleted for both you and the other person.',
      cancelLabel: 'Cancel',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: () => {
        void deleteTask(currentTask.id)
          .then(() => {
            if (onBack) onBack();
            else navigateTo('TaskList');
          })
          .catch((err) => {
            showAlert({
              icon: 'alert-circle-outline',
              title: 'Couldn’t delete reminder',
              message: (err as Error).message || 'Check your connection and try again.',
            });
          });
      },
    });
  };

  const menuItem = (label: string, icon: keyof typeof Ionicons.glyphMap, onPress: () => void, more = false, destructive = false) => (
    <TouchableOpacity key={label} onPress={onPress} accessibilityRole="menuitem" accessibilityLabel={label}
      style={styles.menuItem} activeOpacity={0.65}>
      <Ionicons name={icon} size={20} color={destructive ? colors.textError : colors.primary} />
      <Text style={[styles.menuText, { color: destructive ? colors.textError : colors.textPrimary }]}>{label}</Text>
      {more && <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />}
    </TouchableOpacity>
  );

  const renderHeader = () => (
    <View style={styles.headerBlock}>
      <View style={[styles.cardBlock, { backgroundColor: colors.bgCard, borderColor: colors.borderDefault }]}>
        <Text selectable style={[styles.taskTitle, { color: colors.textPrimary }]}>{currentTask.title}</Text>
        {!!currentTask.note && (
          <Text selectable style={[styles.noteText, { color: colors.textSecondary }]}>{currentTask.note}</Text>
        )}
        <View style={[styles.metadata, { borderTopColor: colors.borderDefault }]}>
          <View style={styles.personRow}>
            {personal ? (
              <Ionicons name="person-outline" size={14} color={colors.textSecondary} />
            ) : (
              <Avatar size={22} initials={outgoing ? currentTask.assigneeInitials : currentTask.assignerInitials} />
            )}
            <Text style={[styles.personName, { color: colors.textSecondary }]}>
              {personal ? 'Personal' : outgoing ? `To ${currentTask.assigneeName}` : `From ${currentTask.assignerName}`}
            </Text>
          </View>
          {overdue ? (
            <View style={[styles.overdueBadge, { backgroundColor: colors.priority.High.bg, borderColor: colors.priority.High.border }]}>
              <Ionicons name="alert-circle-outline" size={14} color={colors.priority.High.text} />
              <Text style={[typography.caption, { color: colors.priority.High.text }]}>Overdue</Text>
            </View>
          ) : <StatusBadge status={currentTask.status} />}
          <PriorityTag priority={currentTask.priority} />
        </View>
      </View>
      {audioUrl && (
        <View style={styles.notes}>
          <Text style={[typography.h3, { color: colors.textPrimary }]}>Voice note</Text>
          <AudioPlayer audioUrl={audioUrl} durationText={currentTask.audioNoteDuration || 'Voice note'} />
        </View>
      )}

      {(currentTask.attachmentIv || currentTask.attachmentName) && (
        <TaskPhoto key={`${currentUser?.id}:${currentTask.id}:${currentTask.attachmentIv}:${currentTask.attachmentObjectId}`}
          task={currentTask} account={currentUser?.id ?? null} onOpen={openImageViewer} />
      )}
    </View>
  );

  const showMenuButton = canAct || currentTask.isCreatedByMe;
  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bgCard }]}>
      <KeyboardAvoidingView
        style={[styles.innerContainer, { backgroundColor: colors.bgScreen }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Top Header Navigation */}
        <View onLayout={event => setNavHeight(event.nativeEvent.layout.height)}
          style={[styles.topNav, { borderBottomColor: colors.borderDefault, backgroundColor: colors.bgCard }]}>
          <TouchableOpacity
            onPress={handleGoBack}
            style={styles.iconButton}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name={Platform.OS === 'android' ? 'arrow-back' : 'chevron-back'} size={25} color={colors.primary} />
          </TouchableOpacity>

          <Text accessibilityRole="header" numberOfLines={1} ellipsizeMode="tail"
            style={[styles.navTitle, { color: colors.textPrimary }]}>{currentTask.title}</Text>
          <TouchableOpacity style={styles.navSchedule} onPress={() => setShowSchedule(true)}
            accessibilityRole="button" accessibilityLabel={`Show schedule details, ${dateLabel} ${timeLabel ?? ''}`}>
            <Text numberOfLines={timeLabel ? 1 : 2} style={[styles.navDate, { color: colors.textSecondary }]}>{dateLabel}</Text>
            {timeLabel && <Text style={[styles.navTime, { color: overdue ? colors.priority.High.text : colors.textPrimary }]}>{timeLabel}</Text>}
          </TouchableOpacity>
          {showMenuButton && (
            <TouchableOpacity style={styles.iconButton} onPress={() => { Keyboard.dismiss(); setMenu('actions'); }}
              accessibilityRole="button" accessibilityLabel="Reminder actions" accessibilityState={{ expanded: !!menu }}>
              <Ionicons name="ellipsis-vertical" size={21} color={colors.textPrimary} />
            </TouchableOpacity>
          )}
        </View>

        <Modal visible={showMenuButton && menu !== null} transparent animationType="fade"
          onRequestClose={() => setMenu(menu === 'snooze' ? 'actions' : null)}>
          <SafeAreaView style={styles.menuOverlay} accessibilityViewIsModal>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenu(null)} accessibilityLabel="Close menu" accessibilityRole="button" />
            <View accessibilityRole="menu" style={[styles.menu, { marginTop: navHeight, backgroundColor: colors.bgCard, borderColor: colors.borderDefault }]}>
              <ScrollView bounces={false}>
                {awaitingConfirmation ? (
                  <>
                    {menuItem('Reopen', 'refresh-outline', () => setStatus('Upcoming'))}
                    {menuItem('Confirm completion', 'checkmark-circle-outline', () => setStatus('Completed'))}
                  </>
                ) : menu === 'snooze' ? (
                  <>
                    {menuItem('Snooze', 'chevron-back', () => setMenu('actions'))}
                    <View style={[styles.menuDivider, { backgroundColor: colors.borderDefault }]} />
                    {snoozeOptions.map(option => menuItem(option.label, option.minutes ? 'time-outline' : 'calendar-outline', () => snooze(option.minutes)))}
                  </>
                ) : canAct ? (
                  <>
                    {menuItem('Snooze', 'alarm-outline', () => setMenu('snooze'), true)}
                    <View style={[styles.menuDivider, { backgroundColor: colors.borderDefault }]} />
                    {menuItem('Mark as completed', 'checkmark-circle-outline',
                      () => setStatus(personal ? 'Completed' : 'Done, pending confirmation'))}
                  </>
                ) : null}
                {currentTask.isCreatedByMe && menu !== 'snooze' && (
                  <>
                    {canAct && <View style={[styles.menuDivider, { backgroundColor: colors.borderDefault }]} />}
                    {menuItem('Delete reminder', 'trash-outline', confirmDelete, false, true)}
                  </>
                )}
              </ScrollView>
            </View>
          </SafeAreaView>
        </Modal>

        {/* Chat / Detail List */}
        <View style={styles.chatArea}>
          <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Image
              source={isDark ? wavesDark : wavesLight}
              resizeMode="repeat"
              style={styles.waveBg}
            />
          </View>
          <FlatList
          ref={flatListRef}
          style={styles.flatList}
          data={messages}
          onScrollToIndexFailed={({ index, averageItemLength }) => {
            if (jumpRetries.current++ >= 3) return;
            flatListRef.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
            jumpTimer.current = setTimeout(() => {
              if (index < (flatListRef.current?.props.data?.length ?? 0))
                flatListRef.current?.scrollToIndex({ index, viewPosition: 0.5 });
            }, 120);
          }}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={renderHeader()}
          renderItem={({ item }: { item: ChatMessage }) => (
            <ChatBubble
              taskId={currentTask.id}
              accountId={currentUser?.id ?? null}
              onReply={startReply}
              onQuotePress={jumpToMessage}
              onOpenImage={(uri) => openImageViewer(uri)}
              quoteAuthor={item.replyTo && quoteAuthor(item.replyTo)}
              highlighted={highlightedId === item.id}
              message={{
                ...item,
                onRetry: () => retryChatMessage(currentTask.id, item.id),
                onImagePress: () => openImageViewer(),
              }}
            />
          )}
          contentContainerStyle={[styles.listContent, { flexGrow: 1 }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          bounces={true}
          alwaysBounceVertical={true}
          overScrollMode="always"
        />
        </View>

        <View style={[styles.footerContainer, { backgroundColor: colors.bgCard, borderTopColor: colors.borderDefault }]}>
          {replyTo && <View style={[styles.replyPreview, { backgroundColor: colors.bgSubtle, borderLeftColor: colors.primary }]}>
            <TouchableOpacity style={{ flex: 1 }} onPress={() => jumpToMessage(replyTo.id)} accessibilityRole="button">
              <Text numberOfLines={1} style={{ color: colors.primary, fontSize: 13, fontWeight: '600' }}>{quoteAuthor(replyTo)}</Text>
              <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: 13 }}>{replyTo.preview}</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Cancel reply" style={{ padding: 10 }}
              onPress={() => setDraftQuote(undefined)}>
              <Ionicons name="close" size={19} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>}
          {isOtherTyping && (
            <Text style={[styles.typingIndicator, { color: colors.textSecondary }]}>Typing…</Text>
          )}
          <View
            style={[
              styles.chatInputRow,
              { backgroundColor: colors.bgSearch, borderColor: colors.borderDefault },
            ]}
          >
            <TouchableOpacity
              onPress={() => { Keyboard.dismiss(); setShowAttachSheet(true); }}
              disabled={uploadingAttachment}
              style={styles.attachButton}
              accessibilityRole="button"
              accessibilityLabel="Attach photo or document"
            >
              <Ionicons
                name={uploadingAttachment ? 'hourglass-outline' : 'attach-outline'}
                size={22}
                color={uploadingAttachment ? colors.textMuted : colors.textSecondary}
              />
            </TouchableOpacity>
            <VoiceComposer key={currentTask.id} onSend={sendVoiceReply} hasText={!!inputMessage.trim()}>
            <TextInput
              ref={inputRef}
              style={[styles.chatInput, { color: colors.textPrimary, marginLeft: spacing.sm }]}
              placeholder="Reply to this reminder..."
              accessibilityLabel="Reply to this reminder"
              placeholderTextColor={colors.textMuted}
              value={inputMessage}
              onChangeText={handleInputChange}
              onSubmitEditing={handleSend}
              returnKeyType="send"
            />
            {!!inputMessage.trim() && <TouchableOpacity
              onPress={handleSend}
              style={[
                styles.sendButton,
                { backgroundColor: inputMessage.trim() ? colors.primary : colors.bgSubtle },
              ]}
              disabled={!inputMessage.trim()}
              accessibilityRole="button"
              accessibilityLabel="Send message"
            >
              <Ionicons
                name="arrow-up"
                size={16}
                color={inputMessage.trim() ? '#FFFFFF' : colors.textMuted}
              />
            </TouchableOpacity>}
            </VoiceComposer>
          </View>
        </View>
      </KeyboardAvoidingView>
      <ModalShell onDismiss={() => { if (pendingPicker.current) openPicker(); }} visible={showSchedule} onClose={() => setShowSchedule(false)}>
        <Text accessibilityRole="header" style={[typography.h2, { color: colors.textPrimary }]}>Schedule details</Text>
        <ScrollView style={styles.scheduleDetails}>
          <Text style={[typography.bodyBold, { color: colors.textSecondary }]}>Date &amp; time</Text>
          <Text style={[styles.scheduleValue, { color: colors.textPrimary }]}>
            {due === null ? reminderDueLabel(currentTask, now) : new Date(due).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })}
          </Text>
          {active && due !== null && (
            <Text style={[styles.scheduleValue, { color: overdue ? colors.priority.High.text : colors.primary }]}>
              {reminderCountdown(due, now.getTime())}
            </Text>
          )}
          <Text style={[typography.bodyBold, { color: colors.textSecondary }]}>Repeat</Text>
          <Text style={[styles.scheduleValue, { color: colors.textPrimary }]}>
            {{ none: 'Doesn’t repeat', daily: 'Every day', weekly: 'Every week', monthly: 'Every month' }[currentTask.repeatPattern || 'none']}
          </Text>
          <Text style={[typography.bodyBold, { color: colors.textSecondary }]}>Early alerts</Text>
          <Text style={[styles.scheduleValue, { color: colors.textPrimary }]}>
            {uniqueReminderOffsets(currentTask.remindBefore || []).map(readableReminderOffset).join(', ') || 'None'}
          </Text>
        </ScrollView>
        {canReschedule && <>
          <Text style={[styles.scheduleValue, { color: colors.textSecondary }]}>
            Either of you can change the date and time. The other person will be notified.
          </Text>
          <Button title="Edit date and time" loading={savingSchedule} onPress={() => {
            setShowSchedule(false);
            if (Platform.OS === 'ios') pendingPicker.current = true;
            else openPicker();
          }} />
        </>}
        <Button title="Close" variant="text" onPress={() => setShowSchedule(false)} />
      </ModalShell>
      {canReschedule && editingSchedule?.id === currentTask.id && (
        <DateTimePickerModal visible initialDate={editingSchedule.date}
          onClose={() => setEditingSchedule(null)} onApply={saveSchedule} />
      )}
      <PhotoPickerModal
        visible={showAttachSheet}
        hasCustomPhoto={false}
        title="Send Attachment"
        subtitle="Files are end-to-end encrypted (up to 20 MB)"
        onClose={() => setShowAttachSheet(false)}
        onTakePhoto={handleChatTakePhoto}
        onChooseLibrary={handleChatPickImage}
        onChooseDocument={handleChatPickDocument}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0,
  },
  innerContainer: {
    flex: 1,
  },
  missingTask: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  missingTaskTitle: {
    ...typography.h3,
    marginTop: spacing.md,
  },
  missingTaskText: {
    ...typography.body,
    marginTop: spacing.xs,
    textAlign: 'center',
  },
  missingTaskButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    marginTop: spacing.md,
  },
  missingTaskButtonText: {
    ...typography.bodyBold,
  },
  topNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingHorizontal: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconButton: { width: 48, height: 48, justifyContent: 'center', alignItems: 'center' },
  navTitle: { flex: 1, ...typography.h3, fontFamily: 'PlusJakartaSans_700Bold', marginRight: spacing.md },
  navSchedule: { maxWidth: '38%', alignItems: 'flex-end', justifyContent: 'center', minHeight: 48, paddingHorizontal: spacing.xs },
  navDate: { ...typography.subtext, textAlign: 'right', fontSize: 12, lineHeight: 16 },
  navTime: { ...typography.bodyBold, fontVariant: ['tabular-nums'] },
  menuOverlay: { flex: 1, alignItems: 'flex-end', backgroundColor: 'rgba(15, 23, 42, 0.14)' },
  menu: {
    width: 232, maxWidth: '92%', maxHeight: '75%', marginRight: spacing.md,
    paddingVertical: spacing.xs, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, ...shadows.modal,
  },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, minHeight: 48 },
  menuText: { flex: 1, ...typography.bodyBold },
  menuDivider: { height: StyleSheet.hairlineWidth, marginHorizontal: spacing.lg },
  chatArea: { flex: 1, position: 'relative' },
  waveBg: { width: '100%', height: '100%' },
  flatList: { flex: 1 },
  listContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  headerBlock: { marginBottom: spacing.md, marginTop: spacing.lg, gap: spacing.md },
  cardBlock: { borderRadius: radius.lg, padding: spacing.lg, borderWidth: 1, ...shadows.card },
  taskTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 16, lineHeight: 23, letterSpacing: -0.25 },
  noteText: { ...typography.subtext, lineHeight: 20, marginTop: spacing.xs },
  metadata: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginRight: 'auto', maxWidth: '100%', minHeight: 22 },
  personName: { ...typography.subtext, flexShrink: 1 },
  overdueBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: radius.pill, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 3 },
  notes: { gap: spacing.xs },
  scheduleDetails: { marginTop: spacing.xl, maxHeight: 320 },
  scheduleValue: { ...typography.body, marginTop: 3, marginBottom: spacing.lg },
  footerContainer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
    borderTopWidth: 1,
  },
  replyPreview: { flexDirection: 'row', alignItems: 'center', borderLeftWidth: 3, borderRadius: 8,
    paddingLeft: 10, paddingVertical: 4, marginBottom: 6 },
  typingIndicator: {
    fontSize: 12,
    marginBottom: spacing.xs,
    marginLeft: spacing.xs,
  },
  chatInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderWidth: 1,
    marginBottom: spacing.sm,
  },
  attachButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
  },
  chatInput: {
    flex: 1,
    height: 40,
    ...typography.body,
  },
  sendButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
