import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import {
  contacts,
  messages,
  ticketAssignments,
  ticketCustomFieldValues,
  ticketLabelLinks,
  tickets,
} from "@db/schema";
import type {
  ContactRecord,
  MessageRecord,
  TicketAttachmentRecord,
  TicketRecord,
} from "@db/schema";
import type {
  CreateMessageInput,
  CreateTicketInput,
  Message,
  Priority,
  Ticket,
  TicketHistoryItem,
  TicketPatch,
} from "@contracts/helpdesk";
import type {
  CustomFieldValue,
  TicketConfigurationOverview,
  TicketCustomFieldValue,
  TicketLabel,
  TicketOrganization,
} from "@contracts/ticketConfiguration";
import { getDb } from "./connection";
import { stageWebhookEvent } from "./webhooks";
import { linkAttachmentsToMessage, listTicketAttachments, toTicketAttachment } from "./attachments";
import { defaultWorkMode, normalizeWorkModeTransition } from "../domain/ticketWorkflow";
import { creationActor, creationText, messageActivity, statusChangeText } from "../domain/ticketActivity";
import type { TicketEventDraft } from "../domain/ticketActivity";
import { insertTicketEvents } from "./ticketEvents";
import { applyClientGroupAutomation } from "./clients";
import {
  flattenConfiguration,
  getDefaultOrganization,
  getTicketConfiguration,
} from "./ticketConfiguration";
import {
  applicableCustomFields,
  normalizeTags,
  resolveOrganizationSelection,
  validateCustomFieldPatch,
  validateOrganizationSelection,
} from "../domain/ticketMetadata";

type Database = ReturnType<typeof getDb>;
export type TicketTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Transaction = TicketTransaction;
type TicketDbExecutor = Pick<Database, "select">;

const timeFormatter = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" });
const historyFormatter = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" });
const monthNames = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];

const firstResponseMinutes: Record<Priority, number> = {
  Критический: 15,
  Высокий: 30,
  Средний: 120,
  Низкий: 240,
};

const resolutionMinutes: Record<Priority, number> = {
  Критический: 240,
  Высокий: 480,
  Средний: 1440,
  Низкий: 2880,
};

function formatTime(date: Date) {
  return timeFormatter.format(date);
}

function toMessage(record: MessageRecord, attachments: TicketAttachmentRecord[] = []): Message {
  return {
    id: String(record.id),
    kind: record.kind,
    author: record.author,
    text: record.text,
    time: formatTime(record.createdAt),
    attachment: record.attachmentName ?? undefined,
    attachments: attachments.map(toTicketAttachment),
  };
}

function toHistory(records: Array<Pick<TicketRecord, "id" | "subject" | "status" | "createdAt">>): TicketHistoryItem[] {
  return records.slice(0, 10).map((record) => ({
    id: record.id,
    subject: record.subject,
    status: record.status,
    date: historyFormatter.format(record.createdAt),
  }));
}

function toTicket(
  record: TicketRecord,
  contact: ContactRecord,
  timeline: MessageRecord[],
  history: TicketHistoryItem[],
  attachmentRows: TicketAttachmentRecord[],
  metadata: {
    organization: TicketOrganization;
    labels: TicketLabel[];
    customFields: TicketCustomFieldValue[];
  },
): Ticket {
  const completed = record.status === "Решена" || record.resolvedAt !== null;
  const slaStage = completed ? "completed" : record.firstResponseAt ? "resolution" : "first_response";
  const deadline = slaStage === "resolution" ? record.resolutionDueAt : record.firstResponseDueAt;

  return {
    id: record.id,
    contactId: record.contactId,
    subject: record.subject,
    customer: contact.name,
    customerSince: `${monthNames[contact.createdAt.getMonth()]} ${contact.createdAt.getFullYear()} года`,
    initials: contact.initials,
    channel: record.channel,
    workMode: record.workMode,
    preview: record.preview,
    priority: record.priority,
    status: record.status,
    assignee: record.assignee,
    group: record.groupName,
    slaMinutes: completed ? 0 : Math.ceil((deadline.getTime() - Date.now()) / 60_000),
    slaStage,
    resolutionTime: formatTime(record.resolutionDueAt),
    time: formatTime(record.lastActivityAt),
    lastActivityAt: record.lastActivityAt.toISOString(),
    unread: record.unread,
    email: contact.email ?? "Не указан",
    phone: contact.phone ?? "Не указан",
    handle: contact.messengerHandle ?? "Не указан",
    tags: record.tags,
    organization: metadata.organization,
    labels: metadata.labels,
    customFields: metadata.customFields,
    messages: timeline.map((message) => toMessage(message, attachmentRows.filter((item) => item.messageId === message.id))),
    history,
    version: record.version,
  };
}

function toWebhookTicket(record: TicketRecord) {
  return {
    id: record.id,
    contactId: record.contactId,
    subject: record.subject,
    preview: record.preview,
    channel: record.channel,
    workMode: record.workMode,
    priority: record.priority,
    status: record.status,
    assignee: record.assignee,
    group: record.groupName,
    tags: record.tags,
    unread: record.unread,
    version: record.version,
    firstResponseDueAt: record.firstResponseDueAt.toISOString(),
    resolutionDueAt: record.resolutionDueAt.toISOString(),
    firstResponseAt: record.firstResponseAt?.toISOString() ?? null,
    resolvedAt: record.resolvedAt?.toISOString() ?? null,
    lastActivityAt: record.lastActivityAt.toISOString(),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function organizationFromConfiguration(
  configuration: TicketConfigurationOverview,
  ids: { departmentId: number | null; teamId: number | null; agentId: number | null } | undefined,
): TicketOrganization {
  const directory = flattenConfiguration(configuration);
  return {
    departmentId: ids?.departmentId ?? null,
    teamId: ids?.teamId ?? null,
    agentId: ids?.agentId ?? null,
    departmentName: directory.departments.find((item) => item.id === ids?.departmentId)?.name ?? null,
    teamName: directory.teams.find((item) => item.id === ids?.teamId)?.name ?? null,
    agentName: directory.agents.find((item) => item.id === ids?.agentId)?.name ?? null,
  };
}

async function readTicketsMetadata(
  executor: TicketDbExecutor,
  ticketIds: number[],
  configuration: TicketConfigurationOverview,
) {
  if (ticketIds.length === 0) return new Map<number, {
    organization: TicketOrganization;
    labels: TicketLabel[];
    customFields: TicketCustomFieldValue[];
  }>();
  const [assignmentRows, labelLinkRows, valueRows] = await Promise.all([
    executor.select().from(ticketAssignments).where(inArray(ticketAssignments.ticketId, ticketIds)),
    executor.select().from(ticketLabelLinks).where(inArray(ticketLabelLinks.ticketId, ticketIds)),
    executor.select().from(ticketCustomFieldValues).where(inArray(ticketCustomFieldValues.ticketId, ticketIds)),
  ]);
  const labelMap = new Map(configuration.labels.map((label) => [label.id, label]));
  return new Map(ticketIds.map((ticketId) => {
    const assignment = assignmentRows.find((row) => row.ticketId === ticketId);
    const organization = organizationFromConfiguration(configuration, assignment);
    const visibleFieldIds = new Set(applicableCustomFields(configuration.fields, organization.departmentId)
      .map((field) => field.id));
    const labels = labelLinkRows
      .filter((link) => link.ticketId === ticketId)
      .map((link) => labelMap.get(link.labelId))
      .filter((label): label is TicketLabel => Boolean(label));
    const customFields = valueRows
      .filter((row) => row.ticketId === ticketId && visibleFieldIds.has(row.fieldId))
      .map((row) => ({ fieldId: row.fieldId, value: row.value }));
    return [ticketId, { organization, labels, customFields }];
  }));
}

async function readTicketSnapshot(tx: Pick<Transaction, "select">, id: number) {
  const [record] = await tx.select().from(tickets).where(eq(tickets.id, id)).limit(1);
  if (!record) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Не удалось прочитать снимок заявки" });
  const configuration = await getTicketConfiguration(tx);
  const metadata = (await readTicketsMetadata(tx, [id], configuration)).get(id);
  return {
    ...toWebhookTicket(record),
    organization: metadata?.organization ?? organizationFromConfiguration(configuration, undefined),
    labels: metadata?.labels ?? [],
    customFields: metadata?.customFields ?? [],
  };
}

async function assembleTickets(records: TicketRecord[]): Promise<Ticket[]> {
  if (records.length === 0) return [];
  const db = getDb();
  const ticketIds = records.map((record) => record.id);
  const contactIds = [...new Set(records.map((record) => record.contactId))];

  const [contactRows, messageRows, historyRows, attachmentRows, configuration] = await Promise.all([
    db.select().from(contacts).where(inArray(contacts.id, contactIds)),
    db.select().from(messages).where(inArray(messages.ticketId, ticketIds)).orderBy(asc(messages.createdAt), asc(messages.id)),
    db.select({
      id: tickets.id,
      contactId: tickets.contactId,
      subject: tickets.subject,
      status: tickets.status,
      createdAt: tickets.createdAt,
    }).from(tickets).orderBy(desc(tickets.createdAt), desc(tickets.id)),
    listTicketAttachments(ticketIds, db),
    getTicketConfiguration(db),
  ]);
  const metadataByTicket = await readTicketsMetadata(db, ticketIds, configuration);

  const contactMap = new Map(contactRows.map((contact) => [contact.id, contact]));
  const messagesByTicket = new Map<number, MessageRecord[]>();
  for (const message of messageRows) {
    const timeline = messagesByTicket.get(message.ticketId) ?? [];
    timeline.push(message);
    messagesByTicket.set(message.ticketId, timeline);
  }

  return records.map((record) => {
    const contact = contactMap.get(record.contactId);
    if (!contact) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Клиент заявки не найден" });
    const history = toHistory(historyRows.filter((item) => item.contactId === record.contactId && item.id !== record.id));
    const metadata = metadataByTicket.get(record.id) ?? {
      organization: organizationFromConfiguration(configuration, undefined),
      labels: [],
      customFields: [],
    };
    return toTicket(record, contact, messagesByTicket.get(record.id) ?? [], history, attachmentRows.filter((item) => item.ticketId === record.id), metadata);
  });
}

export async function listWorkspaceTickets() {
  const records = await getDb().select().from(tickets)
    .where(isNull(tickets.archivedAt))
    .orderBy(desc(tickets.lastActivityAt), desc(tickets.id));
  return assembleTickets(records);
}

export async function listApiTickets(filters: {
  status?: "open" | Ticket["status"];
  assignee?: string;
  workMode?: Ticket["workMode"];
  limit: number;
  offset: number;
}) {
  const conditions = [isNull(tickets.archivedAt)];
  if (filters.status === "open") conditions.push(ne(tickets.status, "Решена"));
  else if (filters.status) conditions.push(eq(tickets.status, filters.status));
  if (filters.assignee) {
    conditions.push(eq(tickets.assignee, filters.assignee === "me" ? "Алексей Морозов" : filters.assignee));
  }
  if (filters.workMode) conditions.push(eq(tickets.workMode, filters.workMode));
  const records = await getDb().select().from(tickets)
    .where(and(...conditions))
    .orderBy(desc(tickets.lastActivityAt), desc(tickets.id))
    .limit(filters.limit)
    .offset(filters.offset);
  return assembleTickets(records);
}

export async function getWorkspaceTicket(id: number) {
  const [record] = await getDb().select().from(tickets)
    .where(and(eq(tickets.id, id), isNull(tickets.archivedAt)))
    .limit(1);
  if (!record) throw new TRPCError({ code: "NOT_FOUND", message: `Заявка #${id} не найдена` });
  const [ticket] = await assembleTickets([record]);
  return ticket;
}

export async function createTicketRecordInTransaction(
  tx: Transaction,
  input: CreateTicketInput,
  source: "operator" | "api" | "channel" | "form",
  options: { contactId?: number; unread?: number; now?: Date; attachmentName?: string; formId?: number; formName?: string } = {},
) {
  const now = options.now ?? new Date();
  const [existingContact] = options.contactId
    ? await tx.select().from(contacts).where(eq(contacts.id, options.contactId)).limit(1)
    : await tx.select().from(contacts).where(eq(contacts.name, input.customer)).limit(1);
  let contactId = existingContact?.id;
  if (!contactId) {
    const initials = input.customer.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
    const [createdContact] = await tx.insert(contacts).values({
      name: input.customer,
      initials,
      email: input.email ?? null,
      phone: input.phone ?? null,
      messengerHandle: input.handle ?? null,
      createdAt: now,
      updatedAt: now,
    }).$returningId();
    contactId = createdContact.id;
  } else {
    const contactPatch = {
      email: input.email && !existingContact?.email ? input.email : undefined,
      phone: input.phone && !existingContact?.phone ? input.phone : undefined,
      messengerHandle: input.handle && !existingContact?.messengerHandle ? input.handle : undefined,
      updatedAt: input.email || input.phone || input.handle ? now : undefined,
    };
    if (contactPatch.email || contactPatch.phone || contactPatch.messengerHandle) {
      await tx.update(contacts).set(contactPatch).where(eq(contacts.id, contactId));
    }
  }

  await applyClientGroupAutomation(tx, contactId, existingContact?.email ?? input.email);

  const [createdTicket] = await tx.insert(tickets).values({
    contactId,
    subject: input.subject,
    preview: input.text,
    channel: input.channel,
    workMode: defaultWorkMode(input.channel),
    priority: input.priority,
    status: "Новая",
    assignee: "Алексей Морозов",
    groupName: "Поддержка продукта",
    tags: [source === "api" ? "Создано через API" : source === "channel" ? `Входящее ${input.channel}` : source === "form" ? "Создано через форму" : "Создано оператором"],
    formId: options.formId,
    unread: options.unread ?? 0,
    firstResponseDueAt: new Date(now.getTime() + firstResponseMinutes[input.priority] * 60_000),
    resolutionDueAt: new Date(now.getTime() + resolutionMinutes[input.priority] * 60_000),
    lastActivityAt: now,
    createdAt: now,
    updatedAt: now,
  }).$returningId();

  const defaultOrganization = await getDefaultOrganization(tx);
  await tx.insert(ticketAssignments).values({
    ticketId: createdTicket.id,
    ...defaultOrganization,
  });

  await tx.insert(messages).values([
    {
      ticketId: createdTicket.id,
      kind: "system",
      author: creationActor(source, input.channel),
      text: creationText(source, input.channel, options.formName),
      createdAt: now,
    },
    {
      ticketId: createdTicket.id,
      kind: "client",
      author: input.customer,
      text: input.text,
      attachmentName: options.attachmentName ?? null,
      createdAt: new Date(now.getTime() + 1),
    },
  ]);
  await insertTicketEvents(tx, [
    {
      ticketId: createdTicket.id,
      type: "created",
      actor: creationActor(source, input.channel),
      text: creationText(source, input.channel, options.formName),
      now,
    },
  ]);
  const [createdMessage] = await tx.select({ id: messages.id }).from(messages)
    .where(eq(messages.ticketId, createdTicket.id))
    .orderBy(desc(messages.id)).limit(1);
  const ticket = await readTicketSnapshot(tx, createdTicket.id);
  const eventId = await stageWebhookEvent(tx, "ticket.created", createdTicket.id, { ticket }, now);
  return { id: createdTicket.id, eventId, messageId: createdMessage.id };
}

export async function createTicketRecord(
  input: CreateTicketInput,
  source: "operator" | "api" | "form",
  options: { unread?: number; now?: Date; attachmentName?: string; formId?: number; formName?: string } = {},
) {
  return getDb().transaction((tx) => createTicketRecordInTransaction(tx, input, source, options));
}

export async function addInboundTicketMessage(
  tx: Transaction,
  id: number,
  input: { author: string; text: string; attachmentName?: string | null; now?: Date },
) {
  const [current] = await tx.select().from(tickets)
    .where(and(eq(tickets.id, id), isNull(tickets.archivedAt)))
    .limit(1);
  if (!current) throw new TRPCError({ code: "NOT_FOUND", message: `Заявка #${id} не найдена` });
  const now = input.now ?? new Date();
  const reopened = current.status === "Решена";
  const [result] = await tx.update(tickets).set({
    status: reopened ? "Новая" : undefined,
    resolvedAt: reopened ? null : undefined,
    preview: input.text,
    unread: current.unread + 1,
    lastActivityAt: now,
    updatedAt: now,
    version: current.version + 1,
  }).where(and(eq(tickets.id, id), eq(tickets.version, current.version)));
  if (result.affectedRows !== 1) {
    throw new TRPCError({ code: "CONFLICT", message: "Заявка изменилась во время обработки сообщения. Событие будет повторено." });
  }
  if (reopened) {
    await tx.insert(messages).values({
      ticketId: id,
      kind: "system",
      author: "Система",
      text: "Заявка переоткрыта после нового сообщения клиента",
      createdAt: now,
    });
  }
  const [createdMessage] = await tx.insert(messages).values({
    ticketId: id,
    kind: "client",
    author: input.author,
    text: input.text,
    attachmentName: input.attachmentName ?? null,
    createdAt: new Date(now.getTime() + 1),
  }).$returningId();
  const inboundEvents: Array<TicketEventDraft & { now: Date }> = [];
  if (reopened) {
    inboundEvents.push({
      type: "status",
      actor: "Система",
      text: statusChangeText("Решена", "Новая", "новое сообщение клиента"),
      now,
    });
  }
  const incoming = messageActivity("client", input.author, input.text);
  if (incoming) inboundEvents.push({ ...incoming, now });
  await insertTicketEvents(tx, inboundEvents.map((event) => ({ ...event, ticketId: id })));
  const ticket = await readTicketSnapshot(tx, id);
  const eventId = await stageWebhookEvent(tx, "message.created", id, {
    ticket,
    message: {
      id: String(createdMessage.id),
      kind: "client",
      author: input.author,
      text: input.text,
      attachmentName: input.attachmentName ?? null,
      createdAt: now.toISOString(),
    },
  }, now);
  return { messageId: createdMessage.id, eventId };
}

export async function updateTicketRecordInTransaction(
  tx: Transaction,
  id: number,
  expectedVersion: number | null,
  patch: TicketPatch,
  options: { actor?: string } = {},
) {
  const [current] = await tx.select().from(tickets)
    .where(and(eq(tickets.id, id), isNull(tickets.archivedAt)))
    .limit(1);
  if (!current) throw new TRPCError({ code: "NOT_FOUND", message: `Заявка #${id} не найдена` });

  const now = new Date();
  const nextPatch = normalizeWorkModeTransition(current, patch);
  const meaningfulKeys = Object.keys(nextPatch).filter((key) => key !== "unread");
  if (meaningfulKeys.length === 0) {
    if (nextPatch.unread !== undefined) {
      await tx.update(tickets).set({ unread: nextPatch.unread }).where(eq(tickets.id, id));
    }
    return null;
  }
  if (expectedVersion !== null && current.version !== expectedVersion) {
    throw new TRPCError({ code: "CONFLICT", message: "Заявка уже изменена другим оператором. Обновите данные и повторите действие." });
  }

  const configuration = await getTicketConfiguration(tx);
  const directory = flattenConfiguration(configuration);
  const [currentAssignment] = await tx.select().from(ticketAssignments)
    .where(eq(ticketAssignments.ticketId, id)).limit(1);
  const currentOrganization = organizationFromConfiguration(configuration, currentAssignment);
  const organizationTouched = nextPatch.departmentId !== undefined
    || nextPatch.teamId !== undefined
    || nextPatch.agentId !== undefined
    || nextPatch.assignee !== undefined
    || nextPatch.group !== undefined;
  const organizationInput = {
    departmentId: nextPatch.departmentId,
    teamId: nextPatch.teamId,
    agentId: nextPatch.agentId,
  };

  if (nextPatch.group !== undefined) {
    if (nextPatch.departmentId !== undefined || nextPatch.teamId !== undefined) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Не передавайте legacy group вместе с departmentId или teamId" });
    }
    const matches = directory.teams.filter((team) => team.name === nextPatch.group);
    if (matches.length !== 1) {
      throw new TRPCError({ code: "BAD_REQUEST", message: matches.length === 0 ? "Отдел не найден" : "Название отдела неоднозначно, используйте teamId" });
    }
    organizationInput.departmentId = matches[0].departmentId;
    organizationInput.teamId = matches[0].id;
  }
  if (nextPatch.assignee !== undefined) {
    if (nextPatch.agentId !== undefined) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Не передавайте legacy assignee вместе с agentId" });
    }
    if (nextPatch.assignee === "Не назначен") organizationInput.agentId = null;
    else {
      const matches = directory.agents.filter((agent) => agent.name === nextPatch.assignee
        && (organizationInput.teamId === undefined || agent.teamId === organizationInput.teamId));
      if (matches.length !== 1) {
        throw new TRPCError({ code: "BAD_REQUEST", message: matches.length === 0 ? "Исполнитель не найден" : "Имя исполнителя неоднозначно, используйте agentId" });
      }
      organizationInput.agentId = matches[0].id;
    }
  }

  const nextOrganization = resolveOrganizationSelection(currentOrganization, organizationInput, directory);
  const organizationError = validateOrganizationSelection(nextOrganization, directory);
  if (organizationError) throw new TRPCError({ code: "BAD_REQUEST", message: organizationError });
  const nextOrganizationWithNames = organizationFromConfiguration(configuration, nextOrganization);

  if (organizationTouched) {
    const department = directory.departments.find((item) => item.id === nextOrganization.departmentId);
    const team = directory.teams.find((item) => item.id === nextOrganization.teamId);
    const agent = directory.agents.find((item) => item.id === nextOrganization.agentId);
    if (nextOrganization.departmentId !== currentOrganization.departmentId && department && !department.enabled) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Выбранный департамент отключён" });
    }
    if (nextOrganization.teamId !== currentOrganization.teamId && team && (!team.enabled || !department?.enabled)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Выбранный отдел или его департамент отключён" });
    }
    if (nextOrganization.agentId !== currentOrganization.agentId && agent && (!agent.enabled || !team?.enabled || !department?.enabled)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Выбранный исполнитель или его отдел отключён" });
    }
  }

  const nextTags = nextPatch.tags === undefined ? undefined : normalizeTags(nextPatch.tags);
  const currentLabelRows = await tx.select().from(ticketLabelLinks).where(eq(ticketLabelLinks.ticketId, id));
  const currentLabelIds = currentLabelRows.map((row) => row.labelId);
  if (nextPatch.labelIds) {
    for (const labelId of nextPatch.labelIds) {
      const label = configuration.labels.find((item) => item.id === labelId);
      if (!label) throw new TRPCError({ code: "BAD_REQUEST", message: "Метка не найдена" });
      if (!label.enabled && !currentLabelIds.includes(labelId)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `Метка «${label.name}» отключена` });
      }
    }
  }

  const departmentChanged = nextOrganization.departmentId !== currentOrganization.departmentId;
  const shouldValidateCustomFields = nextPatch.customFields !== undefined || departmentChanged;
  const currentCustomRows = shouldValidateCustomFields
    ? await tx.select().from(ticketCustomFieldValues).where(eq(ticketCustomFieldValues.ticketId, id))
    : [];
  const currentCustomValues = currentCustomRows.map((row) => ({ fieldId: row.fieldId, value: row.value }));
  const customValidation = shouldValidateCustomFields
    ? validateCustomFieldPatch(
        configuration.fields,
        currentCustomValues,
        nextPatch.customFields ?? [],
        nextOrganization.departmentId,
      )
    : { values: [] as TicketCustomFieldValue[] };
  if (customValidation.error) throw new TRPCError({ code: "BAD_REQUEST", message: customValidation.error });
  const normalizedCustomValues = customValidation.values ?? [];

  const changes: TicketEventDraft[] = [];
  if (nextPatch.status !== undefined && nextPatch.status !== current.status) {
    changes.push({ type: "status", actor: "", text: statusChangeText(current.status, nextPatch.status) });
  }
  if (nextOrganization.departmentId !== currentOrganization.departmentId) {
    changes.push({ type: "department", actor: "", text: `Департамент: ${currentOrganization.departmentName ?? "Не выбран"} → ${nextOrganizationWithNames.departmentName ?? "Не выбран"}` });
  }
  if (nextOrganization.teamId !== currentOrganization.teamId) {
    changes.push({ type: "team", actor: "", text: `Отдел: ${currentOrganization.teamName ?? "Не выбран"} → ${nextOrganizationWithNames.teamName ?? "Не выбран"}` });
  }
  if (nextOrganization.agentId !== currentOrganization.agentId) {
    changes.push({ type: "assignee", actor: "", text: `Исполнитель: ${currentOrganization.agentName ?? "Не назначен"} → ${nextOrganizationWithNames.agentName ?? "Не назначен"}` });
  }
  if (nextPatch.priority !== undefined && nextPatch.priority !== current.priority) {
    changes.push({ type: "priority", actor: "", text: `Приоритет: ${current.priority} → ${nextPatch.priority}` });
  }
  if (nextPatch.workMode !== undefined && nextPatch.workMode !== current.workMode) {
    const modeLabel = (mode: "ticket" | "chat") => mode === "chat" ? "Быстрый чат" : "Длинная заявка";
    changes.push({ type: "work_mode", actor: "", text: `Режим: ${modeLabel(current.workMode)} → ${modeLabel(nextPatch.workMode)}` });
  }
  if (nextTags && JSON.stringify(nextTags) !== JSON.stringify(normalizeTags(current.tags))) {
    changes.push({ type: "tags", actor: "", text: "Теги обновлены" });
  }
  if (nextPatch.labelIds) {
    const before = [...currentLabelIds].sort((a, b) => a - b);
    const after = [...nextPatch.labelIds].sort((a, b) => a - b);
    if (JSON.stringify(before) !== JSON.stringify(after)) changes.push({ type: "labels", actor: "", text: "Метки обновлены" });
  }
  const changedCustomFields = normalizedCustomValues.filter((item) => {
    const before = currentCustomValues.find((candidate) => candidate.fieldId === item.fieldId)?.value ?? null;
    return JSON.stringify(before) !== JSON.stringify(item.value);
  });
  if (changedCustomFields.length > 0) {
    const names = changedCustomFields.map((item) => configuration.fields.find((field) => field.id === item.fieldId)?.name)
      .filter((name): name is string => Boolean(name));
    changes.push({ type: "fields", actor: "", text: `Поля обновлены: ${names.join(", ")}` });
  }

  const [result] = await tx.update(tickets).set({
    status: nextPatch.status,
    assignee: organizationTouched ? nextOrganizationWithNames.agentName ?? "Не назначен" : undefined,
    groupName: organizationTouched ? nextOrganizationWithNames.teamName ?? nextOrganizationWithNames.departmentName ?? "Не назначено" : undefined,
    priority: nextPatch.priority,
    tags: nextTags,
    unread: nextPatch.unread,
    workMode: nextPatch.workMode,
    firstResponseDueAt: nextPatch.priority && !current.firstResponseAt
      ? new Date(now.getTime() + firstResponseMinutes[nextPatch.priority] * 60_000)
      : undefined,
    resolutionDueAt: nextPatch.priority && nextPatch.status !== "Решена"
      ? new Date(now.getTime() + resolutionMinutes[nextPatch.priority] * 60_000)
      : undefined,
    resolvedAt: nextPatch.status === "Решена" ? now : nextPatch.status !== undefined ? null : undefined,
    updatedAt: now,
    version: current.version + 1,
  }).where(and(eq(tickets.id, id), eq(tickets.version, current.version)));

  if (result.affectedRows !== 1) {
    throw new TRPCError({ code: "CONFLICT", message: "Заявка уже изменена другим оператором. Обновите данные и повторите действие." });
  }

  if (organizationTouched) {
    await tx.insert(ticketAssignments).values({
      ticketId: id,
      ...nextOrganization,
    }).onDuplicateKeyUpdate({
      set: {
        departmentId: nextOrganization.departmentId,
        teamId: nextOrganization.teamId,
        agentId: nextOrganization.agentId,
        updatedAt: now,
      },
    });
  }
  if (nextPatch.labelIds) {
    await tx.delete(ticketLabelLinks).where(eq(ticketLabelLinks.ticketId, id));
    if (nextPatch.labelIds.length > 0) {
      await tx.insert(ticketLabelLinks).values(nextPatch.labelIds.map((labelId) => ({ ticketId: id, labelId })));
    }
  }
  for (const item of normalizedCustomValues) {
    if (item.value === null) {
      await tx.delete(ticketCustomFieldValues)
        .where(and(eq(ticketCustomFieldValues.ticketId, id), eq(ticketCustomFieldValues.fieldId, item.fieldId)));
      continue;
    }
    const value: Exclude<CustomFieldValue, null> = item.value;
    await tx.insert(ticketCustomFieldValues).values({ ticketId: id, fieldId: item.fieldId, value })
      .onDuplicateKeyUpdate({ set: { value, updatedAt: now } });
  }

  if (changes.length > 0) {
    const actor = options.actor ?? "Алексей Морозов";
    await tx.insert(messages).values({
      ticketId: id,
      kind: "system",
      author: "Система",
      text: changes.map((change) => change.text).join(" · "),
      createdAt: now,
    });
    await insertTicketEvents(tx, changes.map((change) => ({
      ticketId: id,
      type: change.type,
      actor,
      text: change.text,
      now,
    })));
  }
  const ticket = await readTicketSnapshot(tx, id);
  return stageWebhookEvent(tx, "ticket.updated", id, { ticket, changes }, now);
}

export async function updateTicketRecord(
  id: number,
  expectedVersion: number,
  patch: TicketPatch,
  options: { actor?: string } = {},
) {
  return getDb().transaction((tx) => updateTicketRecordInTransaction(tx, id, expectedVersion, patch, options));
}

export type TicketMessageInput = Omit<CreateMessageInput, "kind"> & { kind: CreateMessageInput["kind"] | "bot" };
export interface TicketMessageBehavior {
  author?: string;
  activateTicket?: boolean;
  countFirstResponse?: boolean;
  preserveUnread?: boolean;
}

export async function addTicketMessageInTransaction(
  tx: Transaction,
  id: number,
  expectedVersion: number | null,
  input: TicketMessageInput,
  behavior: TicketMessageBehavior = {},
  afterMessage?: (
    tx: Transaction,
    context: { ticketId: number; messageId: number; text: string; now: Date },
  ) => Promise<number | null>,
) {
    const [current] = await tx.select().from(tickets)
      .where(and(eq(tickets.id, id), isNull(tickets.archivedAt)))
      .limit(1);
    if (!current) throw new TRPCError({ code: "NOT_FOUND", message: `Заявка #${id} не найдена` });
    if (expectedVersion !== null && current.version !== expectedVersion) {
      throw new TRPCError({ code: "CONFLICT", message: "В заявке появились новые изменения. Обновите переписку перед ответом." });
    }

    const now = new Date();
    const author = behavior.author ?? (input.kind === "system" ? "Телефония" : input.kind === "bot" ? "Бот" : "Алексей Морозов");
    const activateTicket = behavior.activateTicket ?? input.kind === "operator";
    const countFirstResponse = behavior.countFirstResponse ?? input.kind === "operator";
    const [result] = await tx.update(tickets).set({
      status: activateTicket && current.status === "Новая" ? "В работе" : undefined,
      firstResponseAt: countFirstResponse && !current.firstResponseAt ? now : undefined,
      preview: input.kind === "operator" || input.kind === "bot" ? input.text : undefined,
      unread: behavior.preserveUnread ? undefined : 0,
      lastActivityAt: now,
      updatedAt: now,
      version: current.version + 1,
    }).where(and(eq(tickets.id, id), eq(tickets.version, current.version)));
    if (result.affectedRows !== 1) {
      throw new TRPCError({ code: "CONFLICT", message: "В заявке появились новые изменения. Обновите переписку перед ответом." });
    }

    const [createdMessage] = await tx.insert(messages).values({
      ticketId: id,
      kind: input.kind,
      author,
      text: input.text,
      attachmentName: input.attachmentName ?? null,
      createdAt: now,
    }).$returningId();
    const linkedAttachments = await linkAttachmentsToMessage(tx, {
      ticketId: id,
      messageId: createdMessage.id,
      attachmentIds: input.attachmentIds,
    });
    if (linkedAttachments === null) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Вложение не найдено, уже использовано или ещё не готово" });
    }
    const messageEvents: TicketEventDraft[] = [];
    if (activateTicket && current.status === "Новая") {
      messageEvents.push({ type: "status", actor: author, text: statusChangeText("Новая", "В работе", "первый ответ оператора") });
    }
    const messageEvent = messageActivity(input.kind, author, input.text);
    if (messageEvent) messageEvents.push(messageEvent);
    await insertTicketEvents(tx, messageEvents.map((event) => ({ ticketId: id, ...event, now })));
    const deliveryId = afterMessage
      ? await afterMessage(tx, { ticketId: id, messageId: createdMessage.id, text: input.text, now })
      : null;
    const ticket = await readTicketSnapshot(tx, id);
    const eventId = await stageWebhookEvent(tx, "message.created", id, {
      ticket,
      message: {
        id: String(createdMessage.id),
        kind: input.kind,
        author,
        text: input.text,
        attachmentName: linkedAttachments?.[0]?.name ?? input.attachmentName ?? null,
        attachmentIds: linkedAttachments?.map((item) => item.id) ?? [],
        createdAt: now.toISOString(),
      },
    }, now);
    return { eventId, messageId: createdMessage.id, deliveryId };
}

export async function addMessageRecord(
  id: number,
  expectedVersion: number,
  input: CreateMessageInput,
  afterMessage?: (
    tx: Transaction,
    context: { ticketId: number; messageId: number; text: string; now: Date },
  ) => Promise<number | null>,
) {
  return getDb().transaction((tx) => addTicketMessageInTransaction(tx, id, expectedVersion, input, {}, afterMessage));
}
