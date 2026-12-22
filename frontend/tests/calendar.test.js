import { describe, expect, test } from 'bun:test';
import { calendarDates, initialReminderDate, calendarTaskGroups, localDateKey, monthCalendarDays, moveCalendarDate } from '../src/utils/calendar';
import { REMINDER_SEGMENTS, reminderCountdown, reminderDirection, tasksForSegment } from '../src/utils/reminders';

const task = (id, dueAt) => ({ id, dueAt });

describe('local reminder calendar', () => {
  test('the detail countdown rounds up until due and shows only full minutes overdue', () => {
    const now = Date.UTC(2026, 11, 22, 13, 8);
    const minute = 60_000;
    expect(reminderCountdown(now + 4 * minute - 1, now)).toBe('Due in 4 minutes');
    expect(reminderCountdown(now + 1, now)).toBe('Due in 1 minute');
    expect(reminderCountdown(now, now)).toBe('Due now');
    expect(reminderCountdown(now - minute, now)).toBe('Overdue by 1 minute');
    expect(reminderCountdown(now - 90 * minute, now)).toBe('Overdue by 1h 30m');
    expect(reminderCountdown(now + 25 * 60 * minute, now)).toBe('Due in 1d 1h');
  });

  test('the selected day splits into received and personal reminders versus reminders sent to others', () => {
    const due = new Date(2026, 11, 21, 12).toISOString();
    const incoming = { ...task('incoming', due), isCreatedByMe: false };
    const outgoing = { ...task('outgoing', due), isCreatedByMe: true, assigneePhone: '03000000001' };
    const self = { ...task('self', due), isCreatedByMe: true, assigneePhone: '03000000002' };
    const phone = '+92 300 0000002';
    const tasks = [incoming, outgoing, self];
    expect(tasks.map(item => reminderDirection(item, phone))).toEqual(['incoming', 'outgoing', 'personal']);
    const tomorrow = task('tomorrow', new Date(2026, 11, 22, 12).toISOString());
    const { byDate } = calendarTaskGroups([...tasks, self, tomorrow]);
    const day = byDate.get('2026-12-21');
    expect(REMINDER_SEGMENTS).toEqual(['All', 'For me', 'From me']);
    expect(tasksForSegment(day, 'All', phone)).toEqual(tasks);
    expect(tasksForSegment(day, 'For me', phone)).toEqual([incoming, self]);
    expect(tasksForSegment(day, 'From me', phone)).toEqual([outgoing]);
    expect(tasksForSegment(byDate.get('2026-12-22'), 'From me', phone)).toEqual([]);
    expect(tasksForSegment([...tasks, tomorrow], 'For me', phone)).toEqual([incoming, self, tomorrow]);
  });

  test('the month grid includes adjacent dates and collapses to the selected week', () => {
    const selected = new Date(2026, 11, 21);
    const month = calendarDates(selected, true);
    expect(month.length).toBe(35);
    expect(localDateKey(month[0])).toBe('2026-11-29');
    expect(localDateKey(month.at(-1))).toBe('2027-01-02');
    expect(calendarDates(selected, false).map(day => day.getDate())).toEqual([20, 21, 22, 23, 24, 25, 26]);
    const longMonth = calendarDates(new Date(2026, 7, 30), true);
    expect(longMonth).toHaveLength(42);
    expect(new Set(longMonth.map(localDateKey)).size).toBe(42);
  });

  test('adding on a future day uses that date and never defaults to a past time', () => {
    const now = new Date(2026, 11, 31, 23, 55);
    const future = new Date(2027, 0, 8);
    expect(localDateKey(initialReminderDate(future, now))).toBe('2027-01-08');
    expect(localDateKey(initialReminderDate(now, now))).toBe('2027-01-01');
    expect(initialReminderDate(new Date(2026, 11, 20), now).getTime()).toBeGreaterThan(now.getTime());
  });

  test('leap February has 29 dates and complete weeks with Sunday first', () => {
    const cells = monthCalendarDays(new Date(2024, 1, 12));
    expect(cells.length % 7).toBe(0);
    expect(cells.filter(Boolean).length).toBe(29);
    expect(cells.findIndex(Boolean)).toBe(4);
    expect(cells.filter(Boolean).at(-1).getDate()).toBe(29);
  });

  test('month navigation crosses year boundaries without skipping February from January 31', () => {
    expect(localDateKey(moveCalendarDate(new Date(2026, 0, 31), 1, 'month'))).toBe('2026-02-01');
    expect(localDateKey(moveCalendarDate(new Date(2026, 11, 31), 1, 'month'))).toBe('2027-01-01');
    expect(localDateKey(moveCalendarDate(new Date(2026, 0, 1), -1, 'month'))).toBe('2025-12-01');
  });

  test('day navigation follows local calendar dates across daylight-saving boundaries', () => {
    for (const date of [new Date(2026, 2, 7, 12), new Date(2026, 9, 31, 12)]) {
      const next = moveCalendarDate(date, 1, 'day');
      expect(next.getDate()).toBe(date.getDate() === 31 ? 1 : date.getDate() + 1);
      expect(next.getHours()).toBe(12);
      expect(localDateKey(moveCalendarDate(next, -1, 'day'))).toBe(localDateKey(date));
    }
  });

  test('groups UTC instants into local dates, sorts by time and counts IDs once', () => {
    const late = task('late', new Date(2026, 10, 13, 23, 30).toISOString());
    const early = task('early', new Date(2026, 10, 13, 0, 30).toISOString());
    const next = task('next', new Date(2026, 10, 14, 0, 30).toISOString());
    const { byDate, undated } = calendarTaskGroups([late, next, early, early]);
    expect(byDate.get('2026-11-13').map((item) => item.id)).toEqual(['early', 'late']);
    expect(byDate.get('2026-11-14').map((item) => item.id)).toEqual(['next']);
    expect(undated).toEqual([]);
  });

  test('invalid and missing due dates remain undated instead of being assigned today', () => {
    const { byDate, undated } = calendarTaskGroups([task('missing'), task('bad', 'not-a-date')]);
    expect(byDate.size).toBe(0);
    expect(undated.map((item) => item.id)).toEqual(['missing', 'bad']);
  });
});
