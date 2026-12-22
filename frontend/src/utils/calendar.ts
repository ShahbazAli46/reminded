import type { TaskItem } from '../components/tasks/TaskRowCard';
import { dueTimestamp } from './reminders';

/** Calendar keys and arithmetic always use the viewer's local timezone. */
export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function moveCalendarDate(date: Date, amount: number, unit: 'day' | 'month'): Date {
  // Noon avoids midnight transitions in timezones with daylight-saving changes.
  return unit === 'month'
    ? new Date(date.getFullYear(), date.getMonth() + amount, 1, 12)
    : new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount, 12);
}

export function monthCalendarDays(date: Date): (Date | null)[] {
  const start = new Date(date.getFullYear(), date.getMonth(), 1, 12);
  const length = new Date(date.getFullYear(), date.getMonth() + 1, 0, 12).getDate();
  const cells: (Date | null)[] = Array.from({ length: start.getDay() }, () => null);
  for (let day = 1; day <= length; day++) cells.push(new Date(date.getFullYear(), date.getMonth(), day, 12));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export function calendarTaskGroups(tasks: TaskItem[]): { byDate: Map<string, TaskItem[]>; undated: TaskItem[] } {
  const byDate = new Map<string, TaskItem[]>();
  const undated: TaskItem[] = [];
  const seen = new Set<string>();
  for (const task of tasks) {
    if (seen.has(task.id)) continue;
    seen.add(task.id);
    const timestamp = dueTimestamp(task);
    if (timestamp === null) { undated.push(task); continue; }
    const key = localDateKey(new Date(timestamp));
    const group = byDate.get(key) || [];
    group.push(task);
    byDate.set(key, group);
  }
  for (const group of byDate.values()) group.sort((a, b) => dueTimestamp(a)! - dueTimestamp(b)!);
  return { byDate, undated };
}

/** Include adjacent dates so every displayed row is a full, tappable week. */
export function calendarDates(date: Date, month: boolean): Date[] {
  const start = month ? moveCalendarDate(date, 0, 'month') : date;
  const cells = month ? monthCalendarDays(date).length : 7;
  return Array.from({ length: cells }, (_, index) => moveCalendarDate(start, index - start.getDay(), 'day'));
}

export function initialReminderDate(selected?: Date, now = new Date()): Date {
  const next = new Date(now);
  next.setSeconds(0, 0);
  next.setMinutes(next.getMinutes() + 15);
  if (selected && localDateKey(selected) > localDateKey(now)) {
    next.setFullYear(selected.getFullYear(), selected.getMonth(), selected.getDate());
  }
  return next;
}
