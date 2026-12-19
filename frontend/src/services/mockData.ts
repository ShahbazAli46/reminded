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

export const MOCK_CONTACTS: Contact[] = [];

export const INITIAL_TASKS: TaskItem[] = [];

export const INITIAL_CHAT_MESSAGES: Record<string, ChatMessage[]> = {};
