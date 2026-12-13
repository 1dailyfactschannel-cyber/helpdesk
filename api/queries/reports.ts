import { and, asc, count, eq, gte, inArray, lt } from "drizzle-orm";
import { CHANNELS, PRIORITIES, TICKET_STATUSES, WORK_MODES } from "@contracts/helpdesk";
import type { ReportFilterOptions } from "@contracts/reports";
import {
  clientGroupMemberships,
  clientGroups,
  messages,
  orgAgents,
  orgDepartments,
  orgTeams,
  ticketAssignments,
  ticketLabelLinks,
  ticketLabels,
  tickets,
} from "@db/schema";
import type { ReportFact } from "../domain/reports";
import { getDb } from "./connection";

type Database = ReturnType<typeof getDb>;
type DbExecutor = Pick<Database, "select">;

/**
 * Плоские факты заявок за период [from, toExclusive) по дате создания.
 * Только загрузка и сборка — вся агрегация в api/domain/reports.
 */
export async function loadReportFacts(
  from: Date,
  toExclusive: Date,
  executor: DbExecutor = getDb(),
): Promise<ReportFact[]> {
  const ticketRows = await executor
    .select({
      id: tickets.id,
      contactId: tickets.contactId,
      createdAt: tickets.createdAt,
      channel: tickets.channel,
      status: tickets.status,
      priority: tickets.priority,
      workMode: tickets.workMode,
      unread: tickets.unread,
      firstResponseAt: tickets.firstResponseAt,
      firstResponseDueAt: tickets.firstResponseDueAt,
      resolutionDueAt: tickets.resolutionDueAt,
      resolvedAt: tickets.resolvedAt,
      archivedAt: tickets.archivedAt,
      tags: tickets.tags,
    })
    .from(tickets)
    .where(and(
      gte(tickets.createdAt, from),
      lt(tickets.createdAt, toExclusive),
    ))
    .orderBy(asc(tickets.id));

  if (ticketRows.length === 0) return [];
  const ticketIds = ticketRows.map((ticket) => ticket.id);
  const contactIds = [...new Set(ticketRows.map((ticket) => ticket.contactId))];

  const [assignmentRows, labelRows, membershipRows, messageRows] = await Promise.all([
    executor
      .select({
        ticketId: ticketAssignments.ticketId,
        department: orgDepartments.name,
        team: orgTeams.name,
        agent: orgAgents.name,
      })
      .from(ticketAssignments)
      .leftJoin(orgDepartments, eq(ticketAssignments.departmentId, orgDepartments.id))
      .leftJoin(orgTeams, eq(ticketAssignments.teamId, orgTeams.id))
      .leftJoin(orgAgents, eq(ticketAssignments.agentId, orgAgents.id))
      .where(inArray(ticketAssignments.ticketId, ticketIds)),
    executor
      .select({ ticketId: ticketLabelLinks.ticketId, label: ticketLabels.name })
      .from(ticketLabelLinks)
      .innerJoin(ticketLabels, eq(ticketLabelLinks.labelId, ticketLabels.id))
      .where(inArray(ticketLabelLinks.ticketId, ticketIds)),
    executor
      .select({ contactId: clientGroupMemberships.contactId, group: clientGroups.name })
      .from(clientGroupMemberships)
      .innerJoin(clientGroups, eq(clientGroupMemberships.groupId, clientGroups.id))
      .where(inArray(clientGroupMemberships.contactId, contactIds)),
    executor
      .select({ ticketId: messages.ticketId, value: count() })
      .from(messages)
      .where(inArray(messages.ticketId, ticketIds))
      .groupBy(messages.ticketId),
  ]);

  const assignmentByTicket = new Map(assignmentRows.map((row) => [row.ticketId, row]));
  const labelsByTicket = new Map<number, string[]>();
  for (const row of labelRows) {
    const bucket = labelsByTicket.get(row.ticketId) ?? [];
    bucket.push(row.label);
    labelsByTicket.set(row.ticketId, bucket);
  }
  const groupByContact = new Map(membershipRows.map((row) => [row.contactId, row.group]));
  const messagesByTicket = new Map(messageRows.map((row) => [row.ticketId, Number(row.value)]));

  return ticketRows.map((ticket) => {
    const assignment = assignmentByTicket.get(ticket.id);
    return {
      id: ticket.id,
      createdAt: ticket.createdAt,
      channel: ticket.channel,
      status: ticket.status,
      priority: ticket.priority,
      workMode: ticket.workMode,
      unread: ticket.unread,
      firstResponseAt: ticket.firstResponseAt,
      firstResponseDueAt: ticket.firstResponseDueAt,
      resolutionDueAt: ticket.resolutionDueAt,
      resolvedAt: ticket.resolvedAt,
      archived: ticket.archivedAt !== null,
      department: assignment?.department ?? null,
      team: assignment?.team ?? null,
      agent: assignment?.agent ?? null,
      clientGroup: groupByContact.get(ticket.contactId) ?? null,
      labels: labelsByTicket.get(ticket.id) ?? [],
      tags: ticket.tags,
      messages: messagesByTicket.get(ticket.id) ?? 0,
    };
  });
}

/** Значения фильтров отчёта: статические справочники + реальные данные БД. */
export async function getReportFilterOptions(executor: DbExecutor = getDb()): Promise<ReportFilterOptions> {
  const [departmentRows, teamRows, agentRows, groupRows, labelRows, tagRows] = await Promise.all([
    executor.select({ name: orgDepartments.name }).from(orgDepartments).orderBy(asc(orgDepartments.name)),
    executor.select({ name: orgTeams.name }).from(orgTeams).orderBy(asc(orgTeams.name)),
    executor.select({ name: orgAgents.name }).from(orgAgents).orderBy(asc(orgAgents.name)),
    executor.select({ name: clientGroups.name }).from(clientGroups).orderBy(asc(clientGroups.name)),
    executor.select({ name: ticketLabels.name }).from(ticketLabels).orderBy(asc(ticketLabels.name)),
    executor.select({ tags: tickets.tags }).from(tickets),
  ]);
  const tags = [...new Set(tagRows.flatMap((row) => row.tags))].sort((a, b) => a.localeCompare(b, "ru"));
  return {
    channels: [...CHANNELS],
    statuses: [...TICKET_STATUSES],
    priorities: [...PRIORITIES],
    workModes: [...WORK_MODES],
    archivedStates: ["active", "archived"],
    departments: departmentRows.map((row) => row.name),
    teams: teamRows.map((row) => row.name),
    agents: agentRows.map((row) => row.name),
    clientGroups: groupRows.map((row) => row.name),
    labels: labelRows.map((row) => row.name),
    tags,
  };
}

