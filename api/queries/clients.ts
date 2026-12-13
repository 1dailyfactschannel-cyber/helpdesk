import { asc, desc, eq } from 'drizzle-orm';
import type {
  ClientAutomationRule,
  ClientGroup,
  ClientsOverview,
  CreateClientAutomationInput,
  CreateClientGroupInput,
} from '@contracts/clients';
import {
  clientAutomationRules,
  clientGroupMemberships,
  clientGroups,
  contacts,
  tickets,
} from '@db/schema';
import type { ClientAutomationRuleRecord } from '@db/schema';
import { ApplicationError } from '../applicationError';
import { findClientAutomationMatch, normalizeClientDomainMask } from '../domain/clientAutomation';
import { getDb } from './connection';

type Database = ReturnType<typeof getDb>;
export type ClientTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];

export async function getClientsOverview(): Promise<ClientsOverview> {
  const db = getDb();
  const [contactRows, groupRows, membershipRows, ruleRows, ticketRows] = await Promise.all([
    db.select().from(contacts).orderBy(asc(contacts.name), asc(contacts.id)),
    db.select().from(clientGroups).orderBy(asc(clientGroups.name), asc(clientGroups.id)),
    db.select().from(clientGroupMemberships),
    db.select().from(clientAutomationRules).orderBy(desc(clientAutomationRules.createdAt), desc(clientAutomationRules.id)),
    db.select({
      contactId: tickets.contactId,
      archivedAt: tickets.archivedAt,
      lastActivityAt: tickets.lastActivityAt,
    }).from(tickets),
  ]);

  const groupMap = new Map(groupRows.map((group) => [group.id, group]));
  const membershipMap = new Map(membershipRows.map((membership) => [membership.contactId, membership]));
  const ticketStats = new Map<number, { active: number; total: number; lastActivityAt: Date | null }>();

  for (const ticket of ticketRows) {
    const stats = ticketStats.get(ticket.contactId) ?? { active: 0, total: 0, lastActivityAt: null };
    stats.total += 1;
    if (ticket.archivedAt === null) stats.active += 1;
    if (!stats.lastActivityAt || ticket.lastActivityAt > stats.lastActivityAt) {
      stats.lastActivityAt = ticket.lastActivityAt;
    }
    ticketStats.set(ticket.contactId, stats);
  }

  const groups: ClientGroup[] = groupRows.map((group) => ({
    id: group.id,
    name: group.name,
    description: group.description,
    memberCount: membershipRows.filter((membership) => membership.groupId === group.id).length,
    ruleCount: ruleRows.filter((rule) => rule.groupId === group.id).length,
  }));

  const automations: ClientAutomationRule[] = ruleRows.map((rule) => ({
    id: rule.id,
    name: rule.name,
    domainMask: rule.domainMask,
    groupId: rule.groupId,
    groupName: groupMap.get(rule.groupId)?.name ?? 'Группа недоступна',
    enabled: rule.enabled,
    createdAt: rule.createdAt.toISOString(),
    updatedAt: rule.updatedAt.toISOString(),
  }));

  return {
    groups,
    automations,
    clients: contactRows.map((contact) => {
      const membership = membershipMap.get(contact.id);
      const group = membership ? groupMap.get(membership.groupId) : undefined;
      const stats = ticketStats.get(contact.id);
      return {
        id: contact.id,
        name: contact.name,
        initials: contact.initials,
        email: contact.email,
        phone: contact.phone,
        messengerHandle: contact.messengerHandle,
        group: group ? { id: group.id, name: group.name } : null,
        assignmentSource: membership?.source ?? null,
        assignmentRuleId: membership?.ruleId ?? null,
        activeTickets: stats?.active ?? 0,
        totalTickets: stats?.total ?? 0,
        lastActivityAt: stats?.lastActivityAt?.toISOString() ?? null,
        createdAt: contact.createdAt.toISOString(),
      };
    }),
  };
}

export async function createClientGroup(input: CreateClientGroupInput) {
  const db = getDb();
  const [existing] = await db.select({ id: clientGroups.id }).from(clientGroups)
    .where(eq(clientGroups.name, input.name)).limit(1);
  if (existing) throw new ApplicationError('CONFLICT', 'Группа с таким названием уже существует');

  const [created] = await db.insert(clientGroups).values({
    name: input.name,
    description: input.description ?? '',
  }).$returningId();
  return { id: created.id };
}

export async function createClientAutomation(input: CreateClientAutomationInput) {
  const domainMask = normalizeClientDomainMask(input.domainMask);
  if (!domainMask) throw new ApplicationError('VALIDATION_ERROR', 'Некорректная маска домена');
  const db = getDb();
  const [group] = await db.select({ id: clientGroups.id }).from(clientGroups)
    .where(eq(clientGroups.id, input.groupId)).limit(1);
  if (!group) throw new ApplicationError('NOT_FOUND', 'Группа клиентов не найдена');

  const [created] = await db.insert(clientAutomationRules).values({
    name: input.name,
    domainMask,
    groupId: input.groupId,
    enabled: true,
  }).$returningId();
  return { id: created.id, domainMask };
}

export async function assignClientGroup(contactId: number, groupId: number | null) {
  const db = getDb();
  await db.transaction(async (tx) => {
    const [contact] = await tx.select({ id: contacts.id }).from(contacts).where(eq(contacts.id, contactId)).limit(1);
    if (!contact) throw new ApplicationError('NOT_FOUND', 'Клиент не найден');
    if (groupId !== null) {
      const [group] = await tx.select({ id: clientGroups.id }).from(clientGroups).where(eq(clientGroups.id, groupId)).limit(1);
      if (!group) throw new ApplicationError('NOT_FOUND', 'Группа клиентов не найдена');
    }

    if (groupId === null) {
      await tx.delete(clientGroupMemberships).where(eq(clientGroupMemberships.contactId, contactId));
      return;
    }

    await tx.insert(clientGroupMemberships).values({
      contactId,
      groupId,
      source: 'manual',
      ruleId: null,
    }).onDuplicateKeyUpdate({
      set: { groupId, source: 'manual', ruleId: null, updatedAt: new Date() },
    });
  });
}

export async function setClientAutomationEnabled(id: number, enabled: boolean) {
  const [result] = await getDb().update(clientAutomationRules).set({ enabled, updatedAt: new Date() })
    .where(eq(clientAutomationRules.id, id));
  if (result.affectedRows !== 1) throw new ApplicationError('NOT_FOUND', 'Автоматизация не найдена');
}

export async function deleteClientAutomation(id: number) {
  const [result] = await getDb().delete(clientAutomationRules).where(eq(clientAutomationRules.id, id));
  if (result.affectedRows !== 1) throw new ApplicationError('NOT_FOUND', 'Автоматизация не найдена');
}

export async function applyClientGroupAutomation(
  tx: ClientTransaction,
  contactId: number,
  email: string | null | undefined,
): Promise<ClientAutomationRuleRecord | null> {
  if (!email) return null;
  const rules = await tx.select().from(clientAutomationRules).where(eq(clientAutomationRules.enabled, true));
  const match = findClientAutomationMatch(email, rules);
  if (!match) return null;

  await tx.insert(clientGroupMemberships).values({
    contactId,
    groupId: match.groupId,
    source: 'automation',
    ruleId: match.id,
  }).onDuplicateKeyUpdate({
    set: {
      groupId: match.groupId,
      source: 'automation',
      ruleId: match.id,
      updatedAt: new Date(),
    },
  });
  return match;
}
