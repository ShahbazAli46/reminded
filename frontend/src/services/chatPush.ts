import { api } from './apiClient';
import { toChatMessage } from './chatSocket';
import { CryptoService } from './cryptoService';
import { StorageService } from './storageService';
import { localTask } from './syncService';
import { useAppStore } from '../store/useAppStore';

// The Go delta feed does not include chat writes. Resolve a push against the
// authenticated thread, or reuse a message already committed by the socket.
export async function applyChatPush(payload: Record<string, any>, isCurrent: () => boolean): Promise<boolean> {
  const { taskId, commentId } = payload;
  const receipt = payload.type === 'comment_delivered';
  if (typeof taskId !== 'string' || !taskId || typeof commentId !== 'string' || !commentId ||
      payload.eventId !== (receipt ? 'delivered:' : 'comment:') + commentId) return false;
  const { currentUser: user, receiveChatMessage } = useAppStore.getState();
  if (!user || !isCurrent()) return false;
  const cached = (await StorageService.loadLocalChats())[taskId]?.find(item => item.id === commentId);
  if (!isCurrent()) return false;
  if (cached) {
    if (cached.isMe !== receipt || cached.type === 'system') return false;
    if (receipt) await receiveChatMessage(taskId, commentId);
    else await receiveChatMessage(taskId, cached);
    return isCurrent();
  }

  const result = await api.getTaskDetails(taskId);
  const { task, comments } = result?.data || {};
  if (!isCurrent() || !result?.success || task?.id !== taskId || !Array.isArray(comments)) return false;
  const row = comments.find(item => item.id === commentId && item.task_id === taskId);
  if (!row?.sender_id || row.is_system || row.message_type === 'system' ||
      (Number(row.sender_id) === user.id) !== receipt ||
      (receipt && !['delivered', 'opened'].includes(row.read_state))) return false;

  let key = await CryptoService.loadTaskKey(taskId);
  if (!isCurrent()) return false;
  if (!key) {
    const envelope = Number(task.creator_id) === user.id
      ? task.encrypted_task_key_for_creator : task.encrypted_task_key_for_assignee;
    key = await CryptoService.unwrapTaskKey(envelope, taskId);
    if (!key || !isCurrent()) return false;
    await CryptoService.saveTaskKey(taskId, key);
  }
  const message = await toChatMessage(row, user.id, key);
  if (!isCurrent()) return false;
  if (!useAppStore.getState().tasks.some(item => item.id === taskId)) {
    const reminder = await localTask(task, user);
    if (!isCurrent() || !await StorageService.ingestPushTask(reminder)) return false;
    const tasks = await StorageService.loadLocalTasks();
    if (!isCurrent()) return false;
    useAppStore.setState({ tasks });
  }
  await receiveChatMessage(taskId, message);
  return isCurrent();
}
