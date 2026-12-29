import { expect, test } from 'bun:test';
import { activityWindow, buildActivity, taskEvents } from '../src/utils/activity';

const now = new Date(2026, 11, 22, 12).getTime();
const date = offset => new Date(now + offset).toISOString();
const task = { id: 't', title: 'Report', status: 'Upcoming', isCreatedByMe: false,
  assignerName: 'Ali', assigneeName: 'Sam', createdAt: date(-3600000), dueAt: date(50000) };
const message = { id: 'm', type: 'text', isMe: false, createdAt: date(-60000) };
const feed = (messages, read = {}) => buildActivity([task], { t: messages }, [], '123', read, now);

test('groups incoming replies by task and local day, new messages reopen a read group', () => {
  const messages = [message, { ...message, id: 'old', createdAt: date(-86400000) },
    { ...message, id: 'system', type: 'system' }, { ...message, id: 'mine', isMe: true }];
  const read = { 'chat:m': now };
  expect(feed(messages, read).map(i => i.kind)).toEqual(['message', 'assigned', 'message']);
  expect(feed(messages, read)[0].unread).toBe(false);
  messages.push({ ...message, id: 'v', type: 'voice', createdAt: date(-1000) });
  expect(feed(messages, read)[0]).toMatchObject({ kind: 'voice', count: 2, unread: true, name: 'Ali' });
});

test('keeps requests and incoming changes, excludes personal reminders and expired activity', () => {
  const items = buildActivity([{ ...task, createdAt: date(-activityWindow - 1) },
    { ...task, id: 'self', isCreatedByMe: true, assigneePhone: '123', status: 'Done, pending confirmation' }],
    { t: [{ ...message, createdAt: date(-activityWindow - 1) }] },
    [{ id: 'r', senderName: 'Sara', taskTitle: 'Request', createdAt: date(-1000) }], '123', {}, now);
  expect(items.map(i => i.kind)).toEqual(['request']);
});

test('records reschedules and confirmations once and ignores local echoes and delivery receipts', () => {
  const changed = { ...task, isCreatedByMe: true, dueAt: date(100000), status: 'Done, pending confirmation' };
  changed.activityHistory = taskEvents(task, changed, '77', now);
  expect(changed.activityHistory.map(i => i.kind)).toEqual(['confirmation', 'rescheduled']);
  expect(taskEvents(changed, { ...changed, deliveryStatus: 'opened' }, '78', now)).toEqual(changed.activityHistory);
  expect(taskEvents(task, { ...task, status: 'Done, pending confirmation' }, '79', now)).toEqual([]);
});

test('read requests remain pending beyond the activity window', () => {
  const request = { id: 'r', senderName: 'Sara', createdAt: date(-activityWindow - 1) };
  expect(buildActivity([], {}, [request], '123', { 'request:r': now }, now))
    .toMatchObject([{ id: 'request:r', unread: false }]);
});

test('outgoing task creation appears as an activity item', () => {
  const outgoing = { ...task, isCreatedByMe: true, assigneeName: 'Ali', createdAt: date(-1000) };
  expect(taskEvents(undefined, outgoing, 't', now)).toEqual([{ id: 'created:t', kind: 'created', at: Date.parse(outgoing.createdAt) }]);
});

test('shared schedule history uses server dates, skips own edits and preserves earlier changes', () => {
  const changed = { ...task, dueAt: date(300000) };
  const schedule = { previousDueAt: date(120000), editedByMe: false };
  changed.activityHistory = taskEvents(task, changed, '80', now, schedule);
  expect(changed.activityHistory).toEqual([{ id: 'rescheduled:80', kind: 'rescheduled', at: Date.parse(task.createdAt),
    previousDueAt: schedule.previousDueAt, newDueAt: changed.dueAt }]);
  expect(taskEvents(changed, task, '81', now, { editedByMe: true })).toEqual(changed.activityHistory);
  expect(taskEvents(task, changed, '82', now, { editedByMe: false, previousDueAt: changed.dueAt })).toEqual([]);
});
