import { CHANNELS, PRIORITIES, TICKET_STATUSES } from "@contracts/helpdesk";
import type { Channel, Priority, TicketStatus } from "@contracts/helpdesk";
import type { TicketFolderCriteria } from "@contracts/folders";
import { EMPTY_FOLDER_CRITERIA, FOLDER_LIMITS } from "@contracts/folders";

/** Минимальный снимок заявки для проверки критериев — независим от DTO и БД. */
export interface FolderTicketView {
  contactId: number;
  channel: Channel;
  status: TicketStatus;
  priority: Priority;
  assignee: string;
  tags: string[];
  unread: number;
  slaMinutes: number;
}

export const SLA_RISK_THRESHOLD_MINUTES = 30;

function uniqueNumbers(values: number[]): number[] {
  return [...new Set(values.filter((value) => Number.isInteger(value) && value > 0))]
    .slice(0, FOLDER_LIMITS.maxItemsPerCriterion);
}

function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
    if (result.length >= FOLDER_LIMITS.maxItemsPerCriterion) break;
  }
  return result;
}

function pickAllowed<T extends string>(values: string[], allowed: readonly T[]): T[] {
  const set = new Set<string>(allowed);
  return uniqueStrings(values).filter((value): value is T => set.has(value));
}

/** Нормализует критерии из любого внешнего источника: отбрасывает мусор, дедуплицирует, ограничивает размер. */
export function normalizeFolderCriteria(input: unknown): TicketFolderCriteria {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const arrayOfStrings = (key: keyof TicketFolderCriteria) =>
    Array.isArray(raw[key]) ? (raw[key] as unknown[]).filter((item): item is string => typeof item === "string") : [];
  const clientIds = Array.isArray(raw.clientIds)
    ? uniqueNumbers((raw.clientIds as unknown[]).filter((item): item is number => typeof item === "number"))
    : [];
  return {
    clientIds,
    channels: pickAllowed(arrayOfStrings("channels"), CHANNELS),
    statuses: pickAllowed(arrayOfStrings("statuses"), TICKET_STATUSES),
    priorities: pickAllowed(arrayOfStrings("priorities"), PRIORITIES),
    assignees: uniqueStrings(arrayOfStrings("assignees")).map((value) => value.slice(0, 160)),
    tags: uniqueStrings(arrayOfStrings("tags")).map((value) => value.slice(0, 40)),
    unreadOnly: raw.unreadOnly === true,
    slaRiskOnly: raw.slaRiskOnly === true,
  };
}

export function isCriteriaEmpty(criteria: TicketFolderCriteria): boolean {
  return criteria.clientIds.length === 0
    && criteria.channels.length === 0
    && criteria.statuses.length === 0
    && criteria.priorities.length === 0
    && criteria.assignees.length === 0
    && criteria.tags.length === 0
    && !criteria.unreadOnly
    && !criteria.slaRiskOnly;
}

/** Папка без критериев бессмысленна — она просто дублирует общую очередь. */
export function validateFolder(criteria: TicketFolderCriteria): string | null {
  if (isCriteriaEmpty(criteria)) return "Добавьте хотя бы одно условие: клиенты, каналы, статусы, приоритеты, исполнители, теги или флаги";
  return null;
}

/** Проверка заявки по критериям. Все непустые условия — по И; теги — любой из перечисленных. */
export function matchesFolderCriteria(ticket: FolderTicketView, criteria: TicketFolderCriteria): boolean {
  if (criteria.clientIds.length > 0 && !criteria.clientIds.includes(ticket.contactId)) return false;
  if (criteria.channels.length > 0 && !criteria.channels.includes(ticket.channel)) return false;
  if (criteria.statuses.length > 0 && !criteria.statuses.includes(ticket.status)) return false;
  if (criteria.priorities.length > 0 && !criteria.priorities.includes(ticket.priority)) return false;
  if (criteria.assignees.length > 0 && !criteria.assignees.includes(ticket.assignee)) return false;
  if (criteria.tags.length > 0 && !criteria.tags.some((tag) => ticket.tags.includes(tag))) return false;
  if (criteria.unreadOnly && ticket.unread === 0) return false;
  if (criteria.slaRiskOnly && (ticket.status === "Решена" || ticket.slaMinutes > SLA_RISK_THRESHOLD_MINUTES)) return false;
  return true;
}

/** Число активных условий — для бейджа на кнопке фильтра. */
export function countActiveCriteria(criteria: TicketFolderCriteria): number {
  return criteria.clientIds.length
    + criteria.channels.length
    + criteria.statuses.length
    + criteria.priorities.length
    + criteria.assignees.length
    + criteria.tags.length
    + (criteria.unreadOnly ? 1 : 0)
    + (criteria.slaRiskOnly ? 1 : 0);
}

export { EMPTY_FOLDER_CRITERIA };
