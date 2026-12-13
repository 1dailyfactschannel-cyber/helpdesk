import { describe, expect, it } from 'vitest';
import type { Ticket, TicketFolderCriteria } from '../types';
import { EMPTY_FOLDER_CRITERIA } from '../types';
import { countActiveCriteria, matchesFolderCriteria } from './folderCriteria';

function ticket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: 1,
    contactId: 10,
    subject: 'Вопрос',
    customer: 'Иван Петров',
    customerSince: 'января 2024 года',
    initials: 'ИП',
    channel: 'Telegram',
    workMode: 'ticket',
    preview: 'Текст',
    priority: 'Средний',
    status: 'В работе',
    assignee: 'Алексей Морозов',
    group: 'Поддержка продукта',
    slaMinutes: 120,
    slaStage: 'resolution',
    resolutionTime: '18:00',
    time: '12:00',
    lastActivityAt: new Date().toISOString(),
    unread: 0,
    email: 'Не указан',
    phone: 'Не указан',
    handle: 'Не указан',
    tags: [],
    organization: { departmentId: null, teamId: null, agentId: null, departmentName: null, teamName: null, agentName: null },
    labels: [],
    customFields: [],
    messages: [],
    history: [],
    version: 1,
    ...overrides,
  };
}

function criteria(overrides: Partial<TicketFolderCriteria> = {}): TicketFolderCriteria {
  return { ...EMPTY_FOLDER_CRITERIA, ...overrides };
}

describe('matchesFolderCriteria', () => {
  it('пропускает любую заявку при пустых критериях', () => {
    expect(matchesFolderCriteria(ticket(), criteria())).toBe(true);
  });

  it('фильтрует по выбранным клиентам', () => {
    const only = criteria({ clientIds: [10, 11] });
    expect(matchesFolderCriteria(ticket({ contactId: 10 }), only)).toBe(true);
    expect(matchesFolderCriteria(ticket({ contactId: 12 }), only)).toBe(false);
  });

  it('объединяет условия по И', () => {
    const combined = criteria({ channels: ['Telegram'], priorities: ['Высокий'] });
    expect(matchesFolderCriteria(ticket({ priority: 'Высокий' }), combined)).toBe(true);
    expect(matchesFolderCriteria(ticket({ priority: 'Высокий', channel: 'Email' }), combined)).toBe(false);
  });

  it('теги срабатывают по принципу «любой из»', () => {
    const withTags = criteria({ tags: ['VIP', 'Возврат'] });
    expect(matchesFolderCriteria(ticket({ tags: ['Возврат'] }), withTags)).toBe(true);
    expect(matchesFolderCriteria(ticket({ tags: ['Прочее'] }), withTags)).toBe(false);
  });

  it('учитывает флаги непрочитанных и риска SLA', () => {
    const unreadOnly = criteria({ unreadOnly: true });
    expect(matchesFolderCriteria(ticket({ unread: 2 }), unreadOnly)).toBe(true);
    expect(matchesFolderCriteria(ticket({ unread: 0 }), unreadOnly)).toBe(false);

    const risk = criteria({ slaRiskOnly: true });
    expect(matchesFolderCriteria(ticket({ slaMinutes: 10 }), risk)).toBe(true);
    expect(matchesFolderCriteria(ticket({ slaMinutes: 90 }), risk)).toBe(false);
    expect(matchesFolderCriteria(ticket({ status: 'Решена', slaMinutes: 0 }), risk)).toBe(false);
  });
});

describe('countActiveCriteria', () => {
  it('считает элементы массивов и флаги', () => {
    expect(countActiveCriteria(criteria())).toBe(0);
    expect(countActiveCriteria(criteria({ clientIds: [1, 2], statuses: ['Новая'], unreadOnly: true }))).toBe(4);
  });
});
