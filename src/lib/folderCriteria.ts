import type { Ticket, TicketFolderCriteria } from '../types';

export const FOLDER_SLA_RISK_MINUTES = 30;

/**
 * Проверка заявки по критериям папки/фильтра. Все непустые условия — по И;
 * теги — любой из перечисленных. Держать в синхроне с api/domain/folders.ts.
 */
export function matchesFolderCriteria(ticket: Ticket, criteria: TicketFolderCriteria): boolean {
  if (criteria.clientIds.length > 0 && !criteria.clientIds.includes(ticket.contactId)) return false;
  if (criteria.channels.length > 0 && !criteria.channels.includes(ticket.channel)) return false;
  if (criteria.statuses.length > 0 && !criteria.statuses.includes(ticket.status)) return false;
  if (criteria.priorities.length > 0 && !criteria.priorities.includes(ticket.priority)) return false;
  if (criteria.assignees.length > 0 && !criteria.assignees.includes(ticket.assignee)) return false;
  if (criteria.tags.length > 0 && !criteria.tags.some((tag) => ticket.tags.includes(tag))) return false;
  if (criteria.unreadOnly && ticket.unread === 0) return false;
  if (criteria.slaRiskOnly && (ticket.status === 'Решена' || ticket.slaMinutes > FOLDER_SLA_RISK_MINUTES)) return false;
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
