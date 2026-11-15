import { describe, expect, test } from 'bun:test';
import { calendarTaskGroups, localDateKey, monthCalendarDays, moveCalendarDate } from '../src/utils/calendar';

const task = (id, dueAt) => ({ id, dueAt });

describe('local reminder calendar', () => {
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
