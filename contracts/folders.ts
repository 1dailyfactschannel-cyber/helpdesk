import type { Channel, Priority, TicketStatus } from "./helpdesk";

/**
 * Критерии папки и расширенного фильтра очереди.
 * Пустой массив = без ограничения; все непустые условия объединяются по И.
 */
export interface TicketFolderCriteria {
  clientIds: number[];
  channels: Channel[];
  statuses: TicketStatus[];
  priorities: Priority[];
  assignees: string[];
  tags: string[];
  unreadOnly: boolean;
  slaRiskOnly: boolean;
}

export const EMPTY_FOLDER_CRITERIA: TicketFolderCriteria = {
  clientIds: [],
  channels: [],
  statuses: [],
  priorities: [],
  assignees: [],
  tags: [],
  unreadOnly: false,
  slaRiskOnly: false,
};

export interface TicketFolder {
  id: number;
  name: string;
  criteria: TicketFolderCriteria;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export const FOLDER_LIMITS = {
  maxNameLength: 120,
  maxItemsPerCriterion: 50,
  maxFolders: 50,
} as const;
