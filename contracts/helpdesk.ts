export const CHANNELS = ['MAX', 'Telegram', 'Телефония', 'Email', 'Форма'] as const;
export const WORK_MODES = ['ticket', 'chat'] as const;
export const TICKET_STATUSES = ['Новая', 'В работе', 'Ожидает клиента', 'Ожидает разработки', 'Решена'] as const;
export const PRIORITIES = ['Критический', 'Высокий', 'Средний', 'Низкий'] as const;
export const MESSAGE_KINDS = ['client', 'operator', 'bot', 'note', 'system'] as const;
export const TICKET_EVENT_TYPES = [
  'created',
  'status',
  'priority',
  'assignee',
  'department',
  'team',
  'work_mode',
  'tags',
  'labels',
  'fields',
  'incoming',
  'outgoing',
  'note',
  'delivery',
  'call',
  'system',
] as const;

export type Channel = (typeof CHANNELS)[number];
export type WorkMode = (typeof WORK_MODES)[number];
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type TicketEventType = (typeof TICKET_EVENT_TYPES)[number];

export const TICKET_EVENT_TYPE_LABELS: Record<TicketEventType, string> = {
  created: 'Создание',
  status: 'Статус',
  priority: 'Приоритет',
  assignee: 'Исполнитель',
  department: 'Департамент',
  team: 'Отдел',
  work_mode: 'Режим',
  tags: 'Теги',
  labels: 'Метки',
  fields: 'Поля',
  incoming: 'Входящее',
  outgoing: 'Ответ',
  note: 'Заметка',
  delivery: 'Доставка',
  call: 'Звонок',
  system: 'Системное',
};

export interface TicketActivityEvent {
  id: number;
  type: TicketEventType;
  actor: string;
  text: string;
  createdAt: string;
}
import type { TicketAttachment } from "./attachments";
import type {
  TicketCustomFieldValue,
  TicketLabel,
  TicketOrganization,
} from "./ticketConfiguration";

export type { TicketAttachment, UploadedAttachment } from "./attachments";
export { ATTACHMENT_MAX_BYTES } from "./attachments";

export type MessageKind = (typeof MESSAGE_KINDS)[number];
export type SlaStage = 'first_response' | 'resolution' | 'completed';

export interface Message {
  id: string;
  kind: MessageKind;
  author: string;
  text: string;
  time: string;
  attachment?: string;
  attachments?: TicketAttachment[];
}

export interface TicketHistoryItem {
  id: number;
  subject: string;
  date: string;
  status: string;
}

export interface Ticket {
  id: number;
  contactId: number;
  subject: string;
  customer: string;
  customerSince: string;
  initials: string;
  channel: Channel;
  workMode: WorkMode;
  preview: string;
  priority: Priority;
  status: TicketStatus;
  assignee: string;
  group: string;
  slaMinutes: number;
  slaStage: SlaStage;
  resolutionTime: string;
  time: string;
  lastActivityAt: string;
  unread: number;
  email: string;
  phone: string;
  handle: string;
  tags: string[];
  organization: TicketOrganization;
  labels: TicketLabel[];
  customFields: TicketCustomFieldValue[];
  messages: Message[];
  history: TicketHistoryItem[];
  version: number;
}

export type TicketPatch = Partial<Pick<
  Ticket,
  'status' | 'assignee' | 'group' | 'priority' | 'unread' | 'workMode' | 'tags'
>> & {
  departmentId?: number | null;
  teamId?: number | null;
  agentId?: number | null;
  labelIds?: number[];
  customFields?: TicketCustomFieldValue[];
};

export interface CreateTicketInput {
  customer: string;
  subject: string;
  text: string;
  channel: Channel;
  priority: Priority;
  email?: string;
  phone?: string;
  handle?: string;
}

export interface CreateMessageInput {
  kind: 'operator' | 'note' | 'system';
  text: string;
  attachmentName?: string;
  attachmentIds?: number[];
}
