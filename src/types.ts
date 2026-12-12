export type View = 'tickets' | 'bots' | 'channels' | 'analytics';
export type Channel = 'MAX' | 'Telegram' | 'Телефония' | 'Email' | 'Форма';
export type TicketStatus = 'Новая' | 'В работе' | 'Ожидает клиента' | 'Решена';
export type Priority = 'Критический' | 'Высокий' | 'Средний' | 'Низкий';
export type MessageKind = 'client' | 'operator' | 'bot' | 'note' | 'system';

export interface Message {
  id: string;
  kind: MessageKind;
  author: string;
  text: string;
  time: string;
  attachment?: string;
}

export interface Ticket {
  id: number;
  subject: string;
  customer: string;
  initials: string;
  channel: Channel;
  preview: string;
  priority: Priority;
  status: TicketStatus;
  assignee: string;
  group: string;
  slaMinutes: number;
  time: string;
  unread: number;
  email: string;
  phone: string;
  handle: string;
  tags: string[];
  messages: Message[];
  history: { id: number; subject: string; date: string; status: string }[];
}

export interface ToastData {
  id: number;
  title: string;
  description?: string;
}
