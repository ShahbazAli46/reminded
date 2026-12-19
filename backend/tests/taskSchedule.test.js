import { describe, expect, mock, test } from 'bun:test';
import { taskScheduleSchema } from '../src/validation/taskSchedule';

let saved;
mock.module('../src/services/task.service.js', () => ({ TaskService: {
  createTask: async (data) => { saved = data; return { task: data, isAssigneeRegistered: true }; },
} }));
mock.module('../src/services/comment.service.js', () => ({ CommentService: {} }));
const { TaskController } = await import('../src/controllers/task.controller');

const payload = {
  encryptedTaskKeyForCreator: 'envelope', encryptedPayload: 'ciphertext',
  payloadIv: 'a'.repeat(24), dueAt: '2027-01-30T15:00:00Z',
  remindBefore: ['10 days', '5 days'],
};
async function create(body) {
  const response = { status: 200, body: null,
    code(value) { this.status = value; return this; },
    send(value) { this.body = value; return this; },
  };
  await TaskController.createTask({ user: { userId: 7, phoneNumber: '+923001234567' }, body }, response);
  return response;
}

describe('reminder schedule API contract', () => {
  test('normalizes equivalent offsets and preserves an explicit empty schedule', () => {
    expect(taskScheduleSchema.parse({ remindBefore: ['1 hour', '60 min', '2 days'] }).remindBefore)
      .toEqual(['2880 min', '60 min']);
    expect(taskScheduleSchema.parse({ remindBefore: [] }).remindBefore).toEqual([]);
  });
  test('rejects malformed, zero, negative, fractional and oversized offsets', () => {
    for (const value of ['0 min', '-1 day', '1.5 days', '5 min garbage', 'Infinity min', '5256001 min', '9007199254740992 days']) {
      expect(taskScheduleSchema.safeParse({ remindBefore: [value] }).success).toBe(false);
    }
    expect(taskScheduleSchema.safeParse({ remindBefore: Array(30).fill('1 min') }).success).toBe(false);
  });
  test('accepts timezone-qualified timestamps and rejects invalid dates', () => {
    expect(taskScheduleSchema.safeParse({ dueAt: '2027-01-30T15:00:00+05:00' }).success).toBe(true);
    for (const dueAt of ['garbage', '2027-02-30T15:00:00Z', '2027-01-30T15:00:00']) {
      expect(taskScheduleSchema.safeParse({ dueAt }).success).toBe(false);
    }
  });
  test('create endpoint forwards the normalized schedule to persistence', async () => {
    const response = await create(payload);
    expect(response.status).toBe(201);
    expect(saved.remindBefore).toEqual(['14400 min', '7200 min']);
    expect(saved.dueAt.toISOString()).toBe(payload.dueAt.replace('Z', '.000Z'));
    expect(response.body.data.task.remindBefore).toEqual(saved.remindBefore);
  });
  test('invalid schedule returns 400 without saving a task', async () => {
    saved = null;
    expect((await create({ ...payload, remindBefore: ['0 min'] })).status).toBe(400);
    expect(saved).toBeNull();
    expect((await create({ ...payload, dueAt: 'invalid' })).status).toBe(400);
    expect(saved).toBeNull();
  });
  test('legacy presets and overdue offline uploads remain accepted', async () => {
    expect((await create({ ...payload, dueAt: '2020-01-01T09:00:00Z', remindBefore: ['15 min', '5 min'] })).status).toBe(201);
    expect(saved.remindBefore).toEqual(['15 min', '5 min']);
  });
});
