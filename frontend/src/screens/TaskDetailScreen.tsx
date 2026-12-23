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
import { Avatar } from '../components/common/Avatar';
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
import { prepareVoiceReply, cacheVoiceReply } from '../services/voiceReply';
import { encryptAndUploadMedia } from '../services/encryptedMediaService';
import { StorageService } from '../services/storageService';

interface TaskDetailScreenProps {
  onBack?: () => void;
}

export const TaskDetailScreen: React.FC<TaskDetailScreenProps> = ({ onBack }) => {
  const {
    tasks,
    activeTaskId,
    chatMessages,
    receiveChatMessage,
    authToken,
    currentUser,
    retryChatMessage,
    updateTaskStatus,
    snoozeTask,
    openImageViewer,
    navigateTo,
  } = useAppStore();

  const { colors, isDark } = useTheme();
  const [showSchedule, setShowSchedule] = useState(false);
  const [menu, setMenu] = useState<'actions' | 'snooze' | null>(null);
  const [navHeight, setNavHeight] = useState(56);
  const [now, setNow] = useState(() => new Date());
  const [inputMessage, setInputMessage] = useState('');
  const showAlert = useAppAlert();
  const sending = useRef(false);
  const [isOtherTyping, setIsOtherTyping] = useState(false);
  const [chatKeyReady, setChatKeyReady] = useState(false);
  const flatListRef = useRef<FlatList>(null);
  const chatSocketRef = useRef<ChatSocket | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const taskKeyRef = useRef<Uint8Array | null>(null);

  const currentTask = tasks.find((t) => t.id === activeTaskId);
  const direction = currentTask && reminderDirection(currentTask, currentUser?.phoneNumber);
  const personal = direction === 'personal';
  const messages = currentTask ? (chatMessages[currentTask.id] || []) : [];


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
        const after = await StorageService.loadChatCursor(taskId);
        const result = await api.getTaskComments(taskId, after, 50);
        if (cancelled || !result?.success) return;
        const rows = Array.isArray(result.data?.comments) ? result.data.comments : [];
        const messages = await Promise.all(rows.map((row: Record<string, any>) =>
          toChatMessage(row, currentUser.id, taskKeyRef.current!)));
        if (cancelled) return;
        await StorageService.mergeChatPage(taskId, messages, result.data?.cursor || after || '');
        useAppStore.setState({ chatMessages: await StorageService.loadLocalChats() });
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
      const encrypted = await CryptoService.encryptText(text, taskKey);
      if (useAppStore.getState().authToken !== authToken || taskKeyRef.current !== taskKey) return;
      const payload = { messageType: 'text' as const, encryptedContent: encrypted.ciphertext, contentIv: encrypted.iv };
      if (!chatSocketRef.current?.sendMessage(payload)) {
        const result = await api.postComment(currentTask.id, payload);
        if (useAppStore.getState().authToken !== authToken) return;
        if (!result?.success || !result.data?.id) throw new Error('Comment not saved');
        await receiveChatMessage(currentTask.id, {
          id: result.data.id, senderId: String(currentUser.id), senderInitials: '', isMe: true,
          type: 'text', content: text, status: 'sent',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        });
      }
      if (taskKeyRef.current !== taskKey) return;
      chatSocketRef.current?.setTyping(false);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      setInputMessage(value => value === inputMessage ? '' : value);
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
      const content = await prepareVoiceReply(voiceReply.uri, voiceReply.peaks);
      if (!isCurrent()) return;
      const encrypted = await CryptoService.encryptText(content, taskKey);
      if (!isCurrent()) return;
      const localContent = await cacheVoiceReply(taskId, encrypted.ciphertext, encrypted.iv, content);
      if (!isCurrent()) return;
      const media = await encryptAndUploadMedia(taskId, voiceReply.uri, taskKey);
      const metadata = await CryptoService.encryptText(JSON.stringify({
        storage: 'r2', objectId: media.objectId, mediaIv: media.iv,
        format: Platform.OS === 'web' ? 'webm' : 'm4a', peaks: voiceReply.peaks,
      }), taskKey);
      const result = await api.postComment(taskId, {
        messageType: 'voice', encryptedContent: metadata.ciphertext, contentIv: metadata.iv,
        voiceDurationSeconds: Math.max(1, Math.round(voiceReply.durationMs / 1000)),
        mediaObjectId: media.objectId, mediaUploadProof: media.uploadProof,
      });
      if (!isCurrent()) return;
      if (!result?.success || !result.data?.id) throw new Error('Voice reply not saved');
      await receiveChatMessage(taskId, {
        id: result.data.id, senderId: String(currentUser.id), senderInitials: '', isMe: true,
        type: 'voice', content: localContent, voiceDuration: voiceReply.durationText, status: 'sent',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
      if (!isCurrent()) return;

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

  const menuItem = (label: string, icon: keyof typeof Ionicons.glyphMap, onPress: () => void, more = false) => (
    <TouchableOpacity key={label} onPress={onPress} accessibilityRole="menuitem" accessibilityLabel={label}
      style={styles.menuItem} activeOpacity={0.65}>
      <Ionicons name={icon} size={20} color={colors.primary} />
      <Text style={[styles.menuText, { color: colors.textPrimary }]}>{label}</Text>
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

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bgCard }]}>
      <StatusBar translucent={false} backgroundColor={colors.bgCard} barStyle={isDark ? 'light-content' : 'dark-content'} />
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
          {canAct && (
            <TouchableOpacity style={styles.iconButton} onPress={() => { Keyboard.dismiss(); setMenu('actions'); }}
              accessibilityRole="button" accessibilityLabel="Reminder actions" accessibilityState={{ expanded: !!menu }}>
              <Ionicons name="ellipsis-vertical" size={21} color={colors.textPrimary} />
            </TouchableOpacity>
          )}
        </View>

        <Modal visible={canAct && menu !== null} transparent animationType="fade"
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
                ) : (
                  <>
                    {menuItem('Snooze', 'alarm-outline', () => setMenu('snooze'), true)}
                    <View style={[styles.menuDivider, { backgroundColor: colors.borderDefault }]} />
                    {menuItem('Mark as completed', 'checkmark-circle-outline',
                      () => setStatus(personal ? 'Completed' : 'Done, pending confirmation'))}
                  </>
                )}
              </ScrollView>
            </View>
          </SafeAreaView>
        </Modal>

        {/* Chat / Detail List */}
        <FlatList
          ref={flatListRef}
          style={styles.flatList}
          data={messages}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={renderHeader()}
          renderItem={({ item }: { item: ChatMessage }) => (
            <ChatBubble
              taskId={currentTask.id}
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

        <View style={[styles.footerContainer, { backgroundColor: colors.bgCard, borderTopColor: colors.borderDefault }]}>
          {isOtherTyping && (
            <Text style={[styles.typingIndicator, { color: colors.textSecondary }]}>Typing…</Text>
          )}
          <View
            style={[
              styles.chatInputRow,
              { backgroundColor: colors.bgSearch, borderColor: colors.borderDefault },
            ]}
          >
            <VoiceComposer key={currentTask.id} onSend={sendVoiceReply} hasText={!!inputMessage.trim()}>
            <TextInput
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
      <ModalShell visible={showSchedule} onClose={() => setShowSchedule(false)}>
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
        <Button title="Close" onPress={() => setShowSchedule(false)} />
      </ModalShell>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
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
