import type { TaskItem } from '../components/tasks/TaskRowCard';
import type { Contact } from '../services/mockData';

export type ReminderFilter = 'All' | 'Overdue' | 'Today' | 'Upcoming' | 'Completed';
export type ReminderGroup = Exclude<ReminderFilter, 'All'> | 'Awaiting confirmation' | 'Awaiting acceptance' | 'Cancelled' | 'Declined';

export const REMINDER_FILTERS: ReminderFilter[] = ['All', 'Overdue', 'Today', 'Upcoming', 'Completed'];
export const REMINDER_GROUPS: ReminderGroup[] = [
  'Overdue', 'Today', 'Upcoming', 'Awaiting confirmation', 'Awaiting acceptance', 'Completed', 'Cancelled', 'Declined',
];

export function dueTimestamp(task: TaskItem): number | null {
  const value = task.dueAt ? Date.parse(task.dueAt) : NaN;
  return Number.isFinite(value) ? value : null;
}

export function reminderGroup(task: TaskItem, now = new Date()): ReminderGroup {
  if (task.status === 'Completed' || task.status === 'Cancelled' || task.status === 'Declined') return task.status;
  if (task.status === 'Done, pending confirmation') return 'Awaiting confirmation';
  if (task.status === 'Awaiting Acceptance') return 'Awaiting acceptance';

  const timestamp = dueTimestamp(task);
  if (timestamp !== null) {
    if (timestamp < now.getTime()) return 'Overdue';
    const due = new Date(timestamp);
    return due.toDateString() === now.toDateString() ? 'Today' : 'Upcoming';
  }
  // Older locally saved reminders only have display text. Never invent an absolute date.
  if (task.status === 'Pending') return 'Overdue';
  if (/^today\b/i.test(task.dueDateText)) return 'Today';
  return 'Upcoming';
}

export function reminderDueLabel(task: TaskItem, now = new Date()): string {
  const timestamp = dueTimestamp(task);
  if (timestamp === null) return task.dueDateText || 'No due date';
  const due = new Date(timestamp);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const day = due.toDateString() === now.toDateString() ? 'Today'
    : due.toDateString() === tomorrow.toDateString() ? 'Tomorrow'
    : due.toDateString() === yesterday.toDateString() ? 'Yesterday'
    : due.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(due.getFullYear() !== now.getFullYear() ? { year: 'numeric' as const } : {}) });
  return `${day}, ${due.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

export interface ReminderPerson {
  key: string;
  name: string;
  initials: string;
  phone?: string;
}

const normalizeName = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
const normalizePhone = (phone: string) => phone.replace(/\D/g, '');

export function reminderPerson(task: TaskItem, contacts: Contact[] = []): ReminderPerson {
  const name = task.isCreatedByMe ? task.assigneeName : task.assignerName;
  const initials = task.isCreatedByMe ? task.assigneeInitials : task.assignerInitials;
  const phone = task.isCreatedByMe ? task.assigneePhone : task.assignerPhone;
  const candidates = contacts.filter((contact) => phone
    ? normalizePhone(contact.phone) === normalizePhone(phone)
    : (normalizeName(contact.name) === normalizeName(name)
      || (normalizeName(contact.name).startsWith(`${normalizeName(name)} `) && contact.initials === initials)));
  const uniqueCandidates = [...new Map(candidates.map((contact) => [normalizePhone(contact.phone), contact])).values()];
  const contact = uniqueCandidates.length === 1 ? uniqueCandidates[0] : undefined;
  const resolvedPhone = phone || contact?.phone;
  return {
    key: resolvedPhone ? `phone:${normalizePhone(resolvedPhone)}` : `name:${normalizeName(name)}:${initials}`,
    name: contact?.name || name,
    initials: contact?.initials || initials,
    phone: resolvedPhone,
  };
}
