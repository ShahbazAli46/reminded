import { z } from 'zod';

// Due time is scheduled separately by clients; offsets must be strictly positive.
export const MAX_PRE_REMINDERS = 29;
export const MAX_OFFSET_MINUTES = 5_256_000;

export function offsetMinutes(value: string): number | null {
  const match = value.trim().toLowerCase().match(/^(\d+)\s*(m|min|minute|minutes|h|hr|hour|hours|d|day|days)?$/);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2] || 'm';
  const minutes = amount * (unit.startsWith('d') ? 1440 : unit.startsWith('h') ? 60 : 1);
  return Number.isSafeInteger(minutes) && minutes > 0 && minutes <= MAX_OFFSET_MINUTES ? minutes : null;
}

export const reminderOffsetsSchema = z.array(z.string().max(40).refine(
  (value) => offsetMinutes(value) !== null,
  'Use a positive whole-minute, hour, or day offset of at most 5256000 minutes',
)).max(MAX_PRE_REMINDERS).transform((values) => [...new Set(values.map((value) => offsetMinutes(value)!))]
  .sort((a, b) => b - a).map((minutes) => `${minutes} min`));

export const taskScheduleSchema = z.object({
  dueAt: z.string().datetime({ offset: true }).optional(),
  remindBefore: reminderOffsetsSchema.optional(),
});
