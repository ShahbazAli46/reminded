import type { TaskItem } from '../components/tasks/TaskRowCard';
import type { ChatMessage } from '../components/chat/ChatBubble';
import type { ReminderRequest } from '../store/useAppStore';

export interface SyncChange {
  sequence: string;
  entity: 'task' | 'comment' | 'contact';
  operation: 'upsert' | 'delete';
  id: string;
  payload: Record<string, any> | null;
}
export interface SyncPage { cursor: string; hasMore: boolean; changes: SyncChange[] }
export interface PendingMutation {
  id: string;
  kind: 'createTask' | 'status' | 'contact';
  entityId: string;
  payload: Record<string, any>;
  failed?: boolean;
  error?: string;
  waitingForTask?: boolean;
}
export interface LocalSyncState { cursor: string; rawTasks: Record<string, Record<string, any>>; rawComments?: Record<string, Record<string, any>> }
export interface PreparedChange extends Omit<SyncChange, 'payload'> {
  raw: Record<string, any> | null;
  task?: TaskItem;
  taskId?: string;
  comment?: ChatMessage;
  request?: ReminderRequest;
  acceptedTaskIds?: string[];
}

export function nextCursor(value: string): string {
  const digits = value.split('');
  for (let index = digits.length - 1; index >= 0; index--) {
    if (digits[index] !== '9') { digits[index] = String(Number(digits[index]) + 1); return digits.join(''); }
    digits[index] = '0';
  }
  return `1${digits.join('')}`;
}

export function validateSyncPage(page: SyncPage, previous: string): void {
  const cursorPattern = /^(0|[1-9][0-9]*)$/;
  if (!page || !cursorPattern.test(page.cursor) || !Array.isArray(page.changes) ||
      page.changes.length > 200 || typeof page.hasMore !== 'boolean') throw new Error('Invalid sync response');
  let cursor = previous;
  for (const change of page.changes) {
    if (!change || change.sequence !== nextCursor(cursor) || !['task', 'comment', 'contact'].includes(change.entity) ||
        !['upsert', 'delete'].includes(change.operation) || !change.id ||
        (change.operation === 'upsert' && (!change.payload || String(change.payload.id) !== change.id))) {
      throw new Error('Incomplete or invalid sync page');
    }
    cursor = change.sequence;
  }
  if (cursor !== page.cursor || (page.hasMore && cursor === previous)) throw new Error('Invalid sync cursor');
}
