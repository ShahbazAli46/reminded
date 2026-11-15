import { TaskItem } from '../components/tasks/TaskRowCard';
import { ChatMessage } from '../components/chat/ChatBubble';

export interface Contact {
  id: string;
  name: string;
  phone: string;
  initials: string;
  recent?: boolean;
  isRegistered?: boolean;
  avatarUrl?: string;
  publicKey?: string;
}

export const MOCK_CONTACTS: Contact[] = [
  { id: '1', name: 'Bilal Ahmed', phone: '+92 333 8891234', initials: 'BA', recent: true, isRegistered: true },
  { id: '2', name: 'Fatima Sheikh', phone: '+92 301 5567890', initials: 'FS', recent: true, isRegistered: true },
  { id: '3', name: 'Ayesha Khan', phone: '+92 301 2345678', initials: 'AK', isRegistered: true },
  { id: '4', name: 'Hamza Malik', phone: '+92 345 1122334', initials: 'HM', isRegistered: false },
  { id: '5', name: 'Mariam Fazal', phone: '+92 321 9988776', initials: 'MF', isRegistered: false },
  { id: '6', name: 'Usman Tariq', phone: '+92 300 4455667', initials: 'UT', isRegistered: true },
  { id: '7', name: 'Zainab Raza', phone: '+92 334 7788990', initials: 'ZR', isRegistered: false },
];

function calendarSampleTasks(): TaskItem[] {
  const today = new Date();
  const examples: [string, number, number, number, boolean][] = [
    ['Team catch-up meeting', 1, 9, 30, false],
    ['Send the project proposal', 1, 13, 0, false],
    ['Pick up the documents', 1, 17, 30, false],
    ['Review the design updates', 2, 10, 0, false],
    ['Confirm dinner plans', 2, 18, 0, false],
    ['Book the dentist appointment', 3, 11, 0, false],
    ['Prepare meeting notes', 5, 14, 0, false],
    ['Weekly planning session', 7, 9, 0, false],
    ['Submit the monthly report', 10, 15, 0, false],
    ['Follow up on the proposal', 14, 10, 30, false],
    ['Share the presentation', 1, 12, 0, true],
    ['Confirm the venue booking', 3, 16, 0, true],
    ['Review next week’s schedule', 7, 11, 0, true],
  ];
  return examples.map(([title, days, hour, minute, created], index) => {
    const due = new Date(today.getFullYear(), today.getMonth(), today.getDate() + days, hour, minute);
    return {
      id: `sample-calendar-${index + 1}`,
      title: `Sample: ${title}`,
      assignerName: created ? 'Me' : index % 2 ? 'Bilal' : 'Fatima',
      assignerInitials: created ? 'ME' : index % 2 ? 'BA' : 'FS',
      assigneeName: created ? 'Usman' : 'Me',
      assigneeInitials: created ? 'UT' : 'ME',
      isCreatedByMe: created,
      dueAt: due.toISOString(),
      dueDateText: due.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
      note: 'Local sample reminder for exploring the calendar and day view.',
      status: 'Upcoming',
      priority: index % 4 === 0 ? 'High' : index % 3 === 0 ? 'Low' : 'Medium',
      remindBefore: [],
    };
  });
}

export const INITIAL_TASKS: TaskItem[] = [
  ...(__DEV__ ? calendarSampleTasks() : []),
  {
    id: 'task-2',
    title: 'Send the lease PDF to the new tenant',
    assignerName: 'Fatima',
    assignerInitials: 'FS',
    assigneeName: 'Ayesha',
    assigneeInitials: 'AK',
    isCreatedByMe: false,
    dueDateText: 'Tomorrow, 10:00 AM',
    note: "It's the signed copy from last month, in the shared drive folder.",
    lastMessage: 'Attaching it now',
    lastMessageStatus: 'delivered',
    status: 'Pending',
    priority: 'Medium',
  },
  {
    id: 'task-3',
    title: 'Return library books',
    assignerName: 'Usman',
    assignerInitials: 'UT',
    assigneeName: 'Ayesha',
    assigneeInitials: 'AK',
    isCreatedByMe: false,
    dueDateText: 'Marked done',
    note: 'Karachi University library, main branch counter, before Friday.',
    lastMessage: 'Dropped them off...',
    lastMessageStatus: 'sent',
    status: 'Done, pending confirmation',
    priority: 'Low',
  },
  {
    id: 'task-4',
    title: 'Confirm venue booking for dinner',
    assignerName: 'Ayesha',
    assignerInitials: 'AK',
    assigneeName: 'Zainab',
    assigneeInitials: 'ZR',
    isCreatedByMe: true,
    dueDateText: 'Sat, 2:00 PM',
    note: 'Call the banquet hall and confirm the reservation size.',
    lastMessage: 'Done, called them',
    lastMessageStatus: 'read',
    status: 'Done, pending confirmation',
    priority: 'High',
  },
  {
    id: 'task-5',
    title: 'Cancel the gym membership trial',
    assignerName: 'Ayesha',
    assignerInitials: 'AK',
    assigneeName: 'Hamza',
    assigneeInitials: 'HM',
    isCreatedByMe: true,
    dueDateText: 'Fri, 11:00 AM',
    note: 'Before the trial period ends and they start billing us.',
    lastMessage: 'Cancelled, thanks',
    lastMessageStatus: 'read',
    status: 'Cancelled',
    priority: 'Low',
  },
  {
    id: 'task-6',
    title: "Drop off Baba's files at the office",
    assignerName: 'Ayesha',
    assignerInitials: 'AK',
    assigneeName: 'Mariam',
    assigneeInitials: 'MF',
    isCreatedByMe: true,
    dueDateText: 'Completed',
    note: 'The blue folder on the hallway table, not the red one.',
    lastMessage: 'Delivered, all done',
    lastMessageStatus: 'read',
    status: 'Completed',
    priority: 'Medium',
  },
];

export const INITIAL_CHAT_MESSAGES: Record<string, ChatMessage[]> = {
  'task-1': [
    {
      id: 'msg-1',
      senderId: 'bilal',
      senderInitials: 'BA',
      isMe: false,
      type: 'system',
      content: 'Bilal shared this reminder with you · Today, 6:30 PM',
      timestamp: '6:30 PM',
    },
    {
      id: 'msg-2',
      senderId: 'ayesha',
      senderInitials: 'AK',
      isMe: false,
      type: 'text',
      content: 'Sure, on my way after work',
      timestamp: '6:42 PM',
    },
    {
      id: 'msg-3',
      senderId: 'me',
      senderInitials: 'AK',
      isMe: true,
      type: 'text',
      content: 'Thank you! No rush, whenever works',
      timestamp: '6:44 PM',
      status: 'sent',
    },
    {
      id: 'msg-4',
      senderId: 'bilal',
      senderInitials: 'BA',
      isMe: false,
      type: 'voice',
      voiceDuration: '0:14',
      timestamp: '6:45 PM',
    },
    {
      id: 'msg-5',
      senderId: 'bilal',
      senderInitials: 'BA',
      isMe: false,
      type: 'image',
      timestamp: '6:46 PM',
    },
  ],
  'task-3': [
    {
      id: 'msg-301',
      senderId: 'ayesha',
      senderInitials: 'AK',
      isMe: false,
      type: 'system',
      content: 'You shared this reminder with Usman · Wed, 2:00 PM',
      timestamp: '2:00 PM',
    },
    {
      id: 'msg-302',
      senderId: 'me',
      senderInitials: 'AK',
      isMe: true,
      type: 'text',
      content: "Don't forget the two Urdu novels too",
      timestamp: '2:05 PM',
      status: 'read',
    },
    {
      id: 'msg-303',
      senderId: 'usman',
      senderInitials: 'UT',
      isMe: false,
      type: 'system',
      content: 'Usman marked this done · Fri, 4:10 PM',
      timestamp: '4:10 PM',
    },
    {
      id: 'msg-304',
      senderId: 'usman',
      senderInitials: 'UT',
      isMe: false,
      type: 'text',
      content: 'Dropped them off just now',
      timestamp: '4:10 PM',
    },
    {
      id: 'msg-305',
      senderId: 'me',
      senderInitials: 'AK',
      isMe: true,
      type: 'text',
      content: 'Perfect, thank you',
      timestamp: '4:12 PM',
      status: 'sending',
    },
    {
      id: 'msg-306',
      senderId: 'me',
      senderInitials: 'AK',
      isMe: true,
      type: 'text',
      content: 'Can you send a photo of the receipt?',
      timestamp: '4:13 PM',
      status: 'failed',
    },
  ],
};
