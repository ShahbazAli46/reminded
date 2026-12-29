import type { TaskItem } from '../components/tasks/TaskRowCard';
import type { ChatMessage } from '../components/chat/ChatBubble';
import type { ReminderRequest } from '../store/useAppStore';
import { reminderDirection } from './reminders';

export const activityWindow = 30 * 86400000;
type ScheduleChange = { previousDueAt?: string; newDueAt?: string };
export type TaskEvent = ScheduleChange & {
  id: string;
  kind: 'created' | 'confirmation' | 'completed' | 'cancelled' | 'rescheduled' | 'reopened' | 'declined' | 'accepted';
  at: number;
};
export type ActivityItem = ScheduleChange & {
  id: string; kind: TaskEvent['kind'] | 'assigned' | 'request' | 'message' | 'voice';
  name: string; title: string; taskId?: string; requestId?: string;
  at: number; unread: boolean; count: number;
};

// Compare incoming sync data with the local state, which already includes our own edits.
export function taskEvents(old: TaskItem | undefined, task: TaskItem, sequence: string, now = Date.now(),
  schedule?: { previousDueAt?: string; editedByMe: boolean }) {
  const events = (old?.activityHistory || []).filter(event => event.at >= now - activityWindow);
  const at = Date.parse(task.updatedAt || task.completedAt || task.createdAt || '') || now;
  if (at < now - activityWindow) return events;
  const add = (kind: TaskEvent['kind']) => events.push({ id: kind + ':' + sequence, kind, at });
  if (!old && task.isCreatedByMe) add('created');
  if (old?.status !== task.status) {
    if (task.status === 'Done, pending confirmation' && task.isCreatedByMe) add('confirmation');
    if (task.status === 'Completed' && !task.isCreatedByMe) add('completed');
    if (task.status === 'Cancelled' && (old || !task.isCreatedByMe)) add('cancelled');
    if (task.status === 'Declined' && task.isCreatedByMe) add('declined');
    if (old && task.status === 'Upcoming' && ['Completed', 'Cancelled', 'Done, pending confirmation'].includes(old.status)) add('reopened');
  }
  const previousDueAt = schedule?.previousDueAt ?? old?.dueAt;
  if (!schedule?.editedByMe && previousDueAt && task.dueAt &&
      Number.isFinite(Date.parse(previousDueAt)) && Number.isFinite(Date.parse(task.dueAt)) &&
      Date.parse(previousDueAt) !== Date.parse(task.dueAt)) {
    events.push({ id: 'rescheduled:' + sequence, kind: 'rescheduled', at, previousDueAt, newDueAt: task.dueAt });
  }
  return events;
}

export function buildActivity(tasks: TaskItem[], chats: Record<string, ChatMessage[]>, requests: ReminderRequest[],
  phone: string | undefined, read: Record<string, number>, now: number) {
  const items: ActivityItem[] = [];
  const cutoff = now - activityWindow;
  const push = (item: Omit<ActivityItem, 'unread' | 'count'>, count = 1) => {
    if (item.kind === 'request' || item.at >= cutoff) items.push({ ...item, count, unread: !read[item.id] });
  };
  for (const request of requests) {
    push({ id: 'request:' + request.id, kind: 'request', requestId: request.id, name: request.senderName,
      title: request.taskTitle, at: Date.parse(request.createdAt || request.requestedAt) || now });
  }
  for (const task of tasks) {
    if (reminderDirection(task, phone) === 'personal') continue;
    const base = { taskId: task.id, title: task.title, name: task.isCreatedByMe ? task.assigneeName : task.assignerName };
    if (!task.isCreatedByMe) push({ ...base, id: 'assigned:' + task.id, kind: 'assigned', at: Date.parse(task.createdAt || '') });
    const history = task.activityHistory ?? taskEvents(undefined, task, task.id, now);
    for (const event of history) push({ ...base, ...event });
    const groups = new Map<string, { last: ChatMessage; at: number; count: number }>();
    for (const message of chats[task.id] || []) {
      if (message.isMe || message.type === 'system') continue;
      const at = Date.parse(message.createdAt || '');
      if (!(at >= cutoff)) continue;
      const day = new Date(at).toDateString();
      const group = groups.get(day);
      if (!group) groups.set(day, { last: message, at, count: 1 });
      else {
        group.count++;
        if (at >= group.at) { group.last = message; group.at = at; }
      }
    }
    for (const { last, at, count } of groups.values()) {
      push({ ...base, at, id: 'chat:' + last.id, kind: last.type === 'voice' ? 'voice' : 'message' }, count);
    }
  }
  return items.sort((a, b) => b.at - a.at);
}
