import { describe, expect, test } from 'bun:test';
import { calendarDayNumber, canMoveReminder, generateIntervalReminders, intervalReminderOffsets, parseReminderOffset, readableReminderOffset, reminderDayLabel, shiftReminderDay, uniqueReminderOffsets } from '../src/utils/intervalReminders';

const now = new Date(2026, 10, 1, 10);
const due = new Date(2026, 10, 16, 15);

describe('interval reminder dates', () => {
  test('15 days / 5 generates three dates including due exactly once', () => {
    const dates = generateIntervalReminders(due, '5', now);
    expect(dates.map(date => calendarDayNumber(date) - calendarDayNumber(now))).toEqual([5, 10, 15]);
    expect(reminderDayLabel(dates[0], due)).toBe('10 days before the reminder is due');
    expect(reminderDayLabel(dates[2], due)).toBe('On the due day');
    expect(intervalReminderOffsets(dates, due, now)).toEqual(['14400 min', '7200 min']);
  });
  test('an uneven interval still includes due and a short same-day task has only due', () => {
    const earlierDue = new Date(2026, 10, 15, 15);
    const dates = generateIntervalReminders(earlierDue, '5', now);
    expect(dates.map(date => calendarDayNumber(date) - calendarDayNumber(now))).toEqual([5, 10, 14]);
    const sameDay = new Date(2026, 10, 1, 15);
    expect(intervalReminderOffsets(generateIntervalReminders(sameDay, '5', now), sameDay, now)).toEqual([]);
  });
  test('validates empty, zero, decimal, negative and oversized inputs before generating', () => {
    for (const value of ['', '0', '-1', '2.5', 'Infinity', '99999999999999999999']) {
      expect(() => generateIntervalReminders(due, value, now)).toThrow();
    }
    expect(() => generateIntervalReminders(new Date(2027, 0, 1), '1', now)).toThrow('more than 30');
    expect(() => generateIntervalReminders(new Date(2040, 0, 1), '999', now)).toThrow('10 years');
    expect(() => generateIntervalReminders(now, '5', now)).toThrow('future');
  });
  test('row controls cannot cross neighbouring dates, now, or move the fixed due row', () => {
    const dates = [new Date(2026, 10, 2, 15), new Date(2026, 10, 3, 15), new Date(2026, 10, 5, 15)];
    expect(canMoveReminder(dates, 0, 1, now)).toBe(false);
    expect(canMoveReminder(dates, 1, -1, now)).toBe(false);
    expect(canMoveReminder(dates, 1, 1, now)).toBe(true);
    expect(canMoveReminder(dates, 2, -1, now)).toBe(false);
    expect(canMoveReminder(dates, 0, -1, new Date(2026, 10, 1, 16))).toBe(false);
  });
  test('revalidates expired slots, changed due dates, duplicates and unsorted rows on submit', () => {
    const dates = generateIntervalReminders(due, '5', now);
    expect(() => intervalReminderOffsets(dates, due, dates[0])).toThrow('no longer valid');
    expect(() => intervalReminderOffsets(dates, shiftReminderDay(due, 1), now)).toThrow('Generate');
    expect(() => intervalReminderOffsets([dates[0], dates[0], due], due, now)).toThrow();
    expect(() => intervalReminderOffsets([dates[1], dates[0], due], due, now)).toThrow();
  });
  test('local-day generation preserves the due clock time across DST and month/year boundaries', () => {
    // Run under TZ=America/New_York: Nov 1, 2026 crosses the fall-back transition.
    const start = new Date(2026, 9, 30, 10);
    const end = new Date(2026, 10, 4, 15);
    const dates = generateIntervalReminders(end, '1', start);
    expect(dates.map(date => date.getHours())).toEqual([15, 15, 15, 15, 15]);
    const offsets = intervalReminderOffsets(dates, end, start);
    expect(offsets[0]).toBe(`${Math.round((end - dates[0]) / 60000)} min`);
    expect(calendarDayNumber(shiftReminderDay(new Date(2026, 11, 31, 15), 1))).toBe(calendarDayNumber(new Date(2027, 0, 1, 15)));
    const springStart = new Date(2026, 2, 6, 10);
    const springDue = new Date(2026, 2, 11, 15);
    const springDates = generateIntervalReminders(springDue, '1', springStart);
    const springOffsets = intervalReminderOffsets(springDates, springDue, springStart);
    for (const [index, value] of springOffsets.entries()) {
      expect(springDue.getTime() - parseReminderOffset(value)).toBe(springDates[index].getTime());
      expect(springDates[index].getHours()).toBe(15);
    }
  });
});

describe('notification offsets', () => {
  test('supports legacy units, deduplicates equivalent offsets and skips invalid / due-time values', () => {
    expect(uniqueReminderOffsets(['1 day', '24 hours', '1440 min', '0 min', '-5 min', 'junk', '15 min junk', '5 min'])).toEqual([86400000, 300000]);
    expect(parseReminderOffset('2 hr')).toBe(7200000);
    expect(parseReminderOffset('5256001 min')).toBe(null);
  });
  test('notification text describes long offsets in days instead of thousands of minutes', () => {
    expect(readableReminderOffset(14400 * 60000)).toBe('10 days');
    expect(readableReminderOffset(60 * 60000)).toBe('1 hour');
    expect(readableReminderOffset(15 * 60000)).toBe('15 min');
  });
});
