export const MAX_REMINDER_ROWS = 30;
export const MAX_OFFSET_MINUTES = 5_256_000;
const MINUTE = 60_000;

// Compare calendar dates independently of the elapsed hours across a DST change.
export function calendarDayNumber(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

export function shiftReminderDay(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function generateIntervalReminders(due: Date, intervalText: string, now = new Date()): Date[] {
  const interval = Number(intervalText);
  if (!/^\d+$/.test(intervalText) || !Number.isSafeInteger(interval) || interval < 1) {
    throw new Error('Enter a whole number of days, starting at 1.');
  }
  if (!Number.isFinite(due.getTime()) || due.getTime() <= now.getTime()) {
    throw new Error('Choose a future due date and time.');
  }
  if ((due.getTime() - now.getTime()) / MINUTE > MAX_OFFSET_MINUTES) {
    throw new Error('Choose a due date within the next 10 years.');
  }
  const days = calendarDayNumber(due) - calendarDayNumber(now);
  const count = Math.max(1, Math.ceil(days / interval));
  if (count > MAX_REMINDER_ROWS) {
    throw new Error(`This creates more than ${MAX_REMINDER_ROWS} reminders. Increase the number of days between reminders.`);
  }
  const anchor = new Date(now.getFullYear(), now.getMonth(), now.getDate(), due.getHours(), due.getMinutes());
  const dates: Date[] = [];
  for (let day = interval; day < days; day += interval) dates.push(shiftReminderDay(anchor, day));
  dates.push(new Date(due));
  return dates;
}

export function canMoveReminder(dates: Date[], index: number, direction: -1 | 1, now = new Date()): boolean {
  if (index < 0 || index >= dates.length - 1) return false; // Due row follows the task date.
  const moved = shiftReminderDay(dates[index], direction);
  const day = calendarDayNumber(moved);
  return moved.getTime() > now.getTime()
    && day >= calendarDayNumber(now)
    && (index === 0 || day > calendarDayNumber(dates[index - 1]))
    && day < calendarDayNumber(dates[index + 1]);
}

export function intervalReminderOffsets(dates: Date[], due: Date, now = new Date()): string[] {
  if (!dates.length || dates.length > MAX_REMINDER_ROWS
    || dates[dates.length - 1].getTime() !== due.getTime()) {
    throw new Error('Generate reminder dates again for the selected due date.');
  }
  let previousDay = -Infinity;
  return dates.flatMap((date, index) => {
    const day = calendarDayNumber(date);
    const minutes = Math.round((due.getTime() - date.getTime()) / MINUTE);
    if (!Number.isFinite(date.getTime()) || date.getTime() <= now.getTime() || day <= previousDay
      || minutes < 0 || minutes > MAX_OFFSET_MINUTES) {
      throw new Error('Some reminder dates are no longer valid. Generate the dates again.');
    }
    previousDay = day;
    if (index === dates.length - 1) return [];
    if (minutes < 1) throw new Error('Reminder dates must be before the due time.');
    return [`${minutes} min`];
  });
}

export function reminderDayLabel(date: Date, due: Date): string {
  const days = calendarDayNumber(due) - calendarDayNumber(date);
  return days === 0 ? 'On the due day' : `${days} ${days === 1 ? 'day' : 'days'} before the reminder is due`;
}

export function parseReminderOffset(value: string): number | null {
  const match = value.trim().toLowerCase().match(/^(\d+)\s*(m|min|minute|minutes|h|hr|hour|hours|d|day|days)?$/);
  if (!match) return null;
  const unit = match[2] || 'm';
  const minutes = Number(match[1]) * (unit.startsWith('d') ? 1440 : unit.startsWith('h') ? 60 : 1);
  return Number.isSafeInteger(minutes) && minutes > 0 && minutes <= MAX_OFFSET_MINUTES ? minutes * MINUTE : null;
}

export function uniqueReminderOffsets(values: string[]): number[] {
  return [...new Set(values.map(parseReminderOffset).filter((value): value is number => value !== null))];
}

export function readableReminderOffset(milliseconds: number): string {
  const minutes = milliseconds / MINUTE;
  if (minutes % 1440 === 0) return `${minutes / 1440} ${minutes === 1440 ? 'day' : 'days'}`;
  if (minutes % 60 === 0) return `${minutes / 60} ${minutes === 60 ? 'hour' : 'hours'}`;
  const days = Math.floor(minutes / 1440);
  if (days) return `${days} ${days === 1 ? 'day' : 'days'}, ${Math.floor(minutes % 1440 / 60)} hr ${minutes % 60} min`;
  return `${minutes} min`;
}
