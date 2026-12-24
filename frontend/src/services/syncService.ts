import { api } from './apiClient';
import { decodeReply } from '../utils/chatReply';
import { decodeFileAttachment } from '../utils/chatFile';
import { tryEncodeR2VoiceRef } from '../utils/chatVoice';
import { cacheVoiceReply } from './voiceReply';
import { StorageService } from './storageService';
import { NotificationService, formatLocalDueDate } from './notificationService';
import { CryptoService } from './cryptoService';
import { getInitials } from '../utils/initials';
import { validateSyncPage } from './syncTypes';
import type { PreparedChange, SyncPage } from './syncTypes';
import type { UserProfile } from '../store/useAppStore';
import type { TaskItem } from '../components/tasks/TaskRowCard';
import type { ChatMessage } from '../components/chat/ChatBubble';

const statuses: Record<string, TaskItem['status']> = {
  upcoming: 'Upcoming', pending: 'Pending', done_pending_confirmation: 'Done, pending confirmation',
  completed: 'Completed', cancelled: 'Cancelled', declined: 'Declined',
};

export async function localTask(row: Record<string, any>, user: UserProfile): Promise<TaskItem> {
  let privateContent: Record<string, any> = {};
  const taskKey = await CryptoService.loadTaskKey(String(row.id));
  if (taskKey && row.encrypted_payload && row.payload_iv) {
    try {
      privateContent = JSON.parse(await CryptoService.decryptText(row.encrypted_payload, row.payload_iv, taskKey));
    } catch {
      privateContent = {};
    }
  }
  const assignerName = row.creator_name || row.creator_phone || 'A contact';
  const assigneeName = row.assignee_name || row.assignee_phone || 'A contact';
  const status = statuses[row.status];
  if (!status) throw new Error('Unknown reminder status');
  return {
    createdAt: row.created_at, updatedAt: row.updated_at,
    id: String(row.id), title: privateContent.title || 'Shared reminder', note: privateContent.details || undefined,
    assignerName, assignerInitials: getInitials(assignerName), assignerPhone: row.creator_phone || undefined,
    assigneeName, assigneeInitials: getInitials(assigneeName), assigneePhone: row.assignee_phone,
    isCreatedByMe: Number(row.creator_id) === user.id,
    dueAt: row.due_at, dueDateText: formatLocalDueDate(row.due_at), status,
    remindBefore: Array.isArray(row.remind_before) ? row.remind_before
      : typeof row.remind_before === 'string' ? JSON.parse(row.remind_before) : ['15 min', '5 min'],
    repeatPattern: row.repeat_pattern || 'none',
    completedAt: status === 'Completed' || status === 'Cancelled' || status === 'Declined' ? row.updated_at : undefined,
    priority: row.priority === 'high' || row.priority === 'urgent' ? 'High' : row.priority === 'low' ? 'Low' : 'Medium',
    deliveryStatus: row.read_state || 'sent',
    attachmentName: privateContent.attachment?.fileName || privateContent.attachmentName || undefined,
    attachmentObjectId: privateContent.attachment?.objectId || undefined,
    attachmentIv: privateContent.attachment?.iv || undefined,
    audioNoteUri: row.audio_note_url || undefined,
    audioNoteDuration: privateContent.audioAttachment?.durationText || privateContent.audioNoteDuration || undefined,
    audioObjectId: privateContent.audioAttachment?.objectId || undefined,
    audioIv: privateContent.audioAttachment?.iv || undefined,
  };
}

async function decryptContent(row: Record<string, any>, task: Record<string, any> | undefined, user: UserProfile) {
  if (!row.content_iv || !row.encrypted_content) return 'Encrypted message unavailable on this device';
  const taskId = String(task?.id || row.task_id);
  let key = await CryptoService.loadTaskKey(taskId);
  if (!key && task) {
    const envelope = Number(task.creator_id) === user.id
      ? task.encrypted_task_key_for_creator : task.encrypted_task_key_for_assignee;
    key = await CryptoService.unwrapTaskKey(envelope, taskId);
    if (key) await CryptoService.saveTaskKey(taskId, key);
  }
  if (key) {
    try { return await CryptoService.decryptText(row.encrypted_content, row.content_iv, key); }
    catch { /* Retain the original encrypted record for future key recovery. */ }
  }
  return 'Encrypted message unavailable on this device';
}

export async function syncUserData(
  user: UserProfile,
  isCurrent: () => boolean,
  onPage: (data: { tasks: TaskItem[]; chatMessages: Record<string, ChatMessage[]>; pendingRequests: any[] }, resumedStatuses: boolean) => void,
): Promise<void> {
  let hasMore = true;
  while (hasMore && isCurrent()) {
    const state = await StorageService.loadSyncState(user.id);
    if (!isCurrent()) return;
    const response = await api.getDeltaSync(state.cursor);
    if (!isCurrent()) return;
    if (!response?.success) throw new Error('Could not refresh reminders');
    const page = response.data as SyncPage;
    validateSyncPage(page, state.cursor);
    if (!page.changes.length) return;
    const rawTasks = { ...state.rawTasks };
    const changes: PreparedChange[] = [];
    for (const change of page.changes) {
      const row = change.payload;
      const prepared: PreparedChange = { ...change, raw: row };
      if (change.entity === 'task') {
        if (row && change.operation === 'upsert') {
          rawTasks[change.id] = row;
          const envelope = Number(row.creator_id) === user.id
            ? row.encrypted_task_key_for_creator : row.encrypted_task_key_for_assignee;
          const taskKey = await CryptoService.unwrapTaskKey(envelope, String(row.id));
          if (taskKey) await CryptoService.saveTaskKey(String(row.id), taskKey);
          prepared.task = await localTask(row, user);
        } else delete rawTasks[change.id];
      } else if (change.entity === 'comment' && row) {
        prepared.taskId = String(row.task_id);
        const rawPlaintext = await decryptContent(row, rawTasks[prepared.taskId], user);
        const fileMeta = decodeFileAttachment(rawPlaintext);
        const decoded = decodeReply(row.message_type, rawPlaintext);
        let content = fileMeta ? fileMeta.fileName : decoded.content;
        if (!fileMeta && row.message_type === 'voice' && content.startsWith('{')) {
          const r2Ref = tryEncodeR2VoiceRef(content);
          if (r2Ref) {
            content = r2Ref;
          } else {
            content = await cacheVoiceReply(prepared.taskId, row.encrypted_content, row.content_iv, content);
            prepared.raw = null;
          }
        }
        const isMe = Number(row.sender_id) === user.id;
        prepared.comment = {
          replyTo: fileMeta?.replyTo ?? decoded.replyTo,
          attachment: fileMeta ?? undefined,
          createdAt: row.created_at,
          id: change.id, senderId: isMe ? 'me' : String(row.sender_id || 'system'),
          senderInitials: getInitials(row.sender_name || 'A contact'), isMe,
          type: row.is_system ? 'system' : row.message_type,
          content, imageUrl: row.message_type === 'image' ? content : undefined,
          voiceDuration: row.voice_duration_seconds ? `${Math.floor(row.voice_duration_seconds / 60)}:${String(row.voice_duration_seconds % 60).padStart(2, '0')}` : undefined,
          timestamp: new Date(row.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          status: row.read_state === 'opened' ? 'read' : row.read_state || 'sent',
        };
      } else if (change.entity === 'contact' && row && row.status === 'pending' && Number(row.receiver_id) === user.id) {
        prepared.request = {
          createdAt: row.created_at,
          id: change.id, senderId: Number(row.sender_id),
          senderName: row.sender_name || row.sender_phone || 'A contact', senderPhone: row.sender_phone || '',
          senderInitials: getInitials(row.sender_name || 'A contact'),
          taskTitle: 'Permission to send reminders', taskDetails: 'This person wants to send you reminders.',
          taskDueDate: '', taskPriority: 'Medium', requestedAt: new Date(row.created_at).toLocaleDateString(),
        };
      } else if (change.entity === 'contact' && row && row.status === 'accepted' && Number(row.sender_id) === user.id) {
        prepared.acceptedTaskIds = Object.values(rawTasks)
          .filter(task => Number(task.creator_id) === user.id && Number(task.assignee_id) === Number(row.receiver_id))
          .map(task => String(task.id));
      }
      changes.push(prepared);
    }
    if (!isCurrent()) return;
    const previousTasks = await StorageService.loadLocalTasks();
    if (!isCurrent()) return;
    const { resumedStatuses, ...data } = await StorageService.applySyncPage(user.id, state.cursor, page, changes);
    if (!isCurrent()) return;
    onPage(data, resumedStatuses);
    // Only touch alarms whose scheduling inputs actually changed.
    const before = new Map(previousTasks.map((task) => [task.id, task]));
    const taskIds = new Set(changes.filter((change) => change.entity === 'task').map((change) => change.id));
    for (const id of taskIds) {
      if (!isCurrent()) return;
      const task = data.tasks.find((item) => item.id === id), old = before.get(id);
      if (!task || task.status !== 'Upcoming') await NotificationService.cancelTaskReminders(id);
      else if (!old || old.dueAt !== task.dueAt || old.title !== task.title || old.status !== task.status ||
          JSON.stringify(old.remindBefore) !== JSON.stringify(task.remindBefore)) {
        await NotificationService.scheduleTaskReminders(task);
      }
      if (!isCurrent()) return;
      if (task && !task.isCreatedByMe && task.deliveryStatus === 'sent') {
        await StorageService.savePendingAck(id, 'delivered');
      }
    }
    hasMore = page.hasMore;
  }
}

export async function flushPendingMutations(isCurrent: () => boolean, retryRejected = false): Promise<boolean> {
  const jobs = await StorageService.loadPendingMutations();
  const creates = new Set(jobs.filter(job => job.kind === 'createTask').map(job => job.entityId));
  let rejected = false;
  for (const job of jobs) {
    if (!isCurrent()) return rejected;
    if (job.waitingForTask) continue;
    // Older builds recorded missing tasks as generic rejections. Confirm once on upgrade.
    const checkMissing = job.kind === 'status' && job.error === 'Task not found' && !creates.has(job.entityId);
    if (job.failed && !retryRejected && !checkMissing) { rejected = true; continue; }
    try {
      let response;
      if (job.kind === 'createTask') response = await api.createTask(job.payload);
      else if (job.kind === 'status') response = await api.updateTaskStatus(job.entityId, job.payload as any);
      else response = await api.respondContactRequest(job.payload.senderId, job.payload.action);
      if (!response?.success) throw new Error('Could not upload pending changes');
      if (!isCurrent()) return rejected;
      await StorageService.removePendingMutation(job.id);
    } catch (error: any) {
      if (!isCurrent()) return rejected;
      const status = error.status;
      // The Go and TypeScript APIs use 404 and 400 respectively for this exact error.
      if (job.kind === 'status' && (status === 404 || status === 400) && error.message === 'Task not found'
          && !creates.has(job.entityId)) {
        await StorageService.deferMissingTaskStatus(job.id);
        continue;
      }
      if (status >= 400 && status < 500 && ![401, 408, 425, 429].includes(status)) {
        await StorageService.rejectPendingMutation(job.id, error.message);
        rejected = true;
        continue;
      }
      throw error;
    }
  }
  return rejected;
}
