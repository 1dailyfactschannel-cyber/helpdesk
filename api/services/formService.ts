import type { FormSubmissionResult, FormSubmissionValues, PublicForm, TicketForm } from "@contracts/forms";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { ApplicationError } from "../applicationError";
import {
  composeSubject,
  composeSubmissionText,
  extractContact,
  normalizeFieldIds,
  slugifyFormName,
  validateFormDefinition,
  validateSubmission,
} from "../domain/forms";
import * as queries from "../queries/forms";
import { createTicket } from "./ticketService";
import { linkAttachmentsToMessage } from "../queries/attachments";
import { getDb } from "../queries/connection";
import { messages, tickets } from "../../db/schema";

export async function listFormsScenario(): Promise<TicketForm[]> {
  return queries.listForms();
}

/** Генерирует уникальный slug: slugify + числовой суффикс при коллизии. */
async function uniqueSlug(name: string) {
  const base = slugifyFormName(name);
  if (!(await queries.slugExists(base))) return base;
  for (let suffix = 2; suffix < 100; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!(await queries.slugExists(candidate))) return candidate;
  }
  throw new ApplicationError("CONFLICT", "Не удалось подобрать уникальный адрес формы — измените название");
}

export async function createFormScenario(input: {
  name: string;
  description: string;
  fields: TicketForm["fields"];
  priority: TicketForm["priority"];
}): Promise<TicketForm> {
  const definitionErrors = validateFormDefinition(input.fields);
  if (definitionErrors.length > 0) {
    throw new ApplicationError("VALIDATION_ERROR", definitionErrors[0]!.message);
  }
  const fields = normalizeFieldIds(input.fields);
  const record = await queries.insertForm({ ...input, fields, slug: await uniqueSlug(input.name) });
  return queries.toTicketForm(record);
}

export async function updateFormScenario(
  id: number,
  expectedVersion: number,
  patch: Partial<Pick<TicketForm, "name" | "description" | "fields" | "priority">>,
): Promise<TicketForm> {
  if (patch.fields) {
    const definitionErrors = validateFormDefinition(patch.fields);
    if (definitionErrors.length > 0) {
      throw new ApplicationError("VALIDATION_ERROR", definitionErrors[0]!.message);
    }
    patch = { ...patch, fields: normalizeFieldIds(patch.fields) };
  }
  const updated = await queries.updateForm(id, expectedVersion, patch);
  if (!updated) {
    const existing = await queries.getForm(id);
    if (!existing) throw new ApplicationError("NOT_FOUND", "Форма не найдена");
    throw new ApplicationError("CONFLICT", "Форма уже изменена в другой сессии. Обновите данные и повторите");
  }
  const forms = await queries.listForms();
  return forms.find((form) => form.id === updated.id)!;
}

export async function setFormEnabledScenario(id: number, expectedVersion: number, enabled: boolean): Promise<TicketForm> {
  const updated = await queries.setFormEnabled(id, expectedVersion, enabled, new Date());
  if (!updated) {
    const existing = await queries.getForm(id);
    if (!existing) throw new ApplicationError("NOT_FOUND", "Форма не найдена");
    throw new ApplicationError("CONFLICT", "Форма уже изменена в другой сессии. Обновите данные и повторите");
  }
  const forms = await queries.listForms();
  return forms.find((form) => form.id === updated.id)!;
}

function toPublicForm(form: TicketForm): PublicForm {
  return { slug: form.slug, name: form.name, description: form.description, fields: form.fields };
}

export async function getPublicFormScenario(slug: string): Promise<PublicForm> {
  const record = await queries.getFormBySlug(slug);
  if (!record || !record.enabled) {
    throw new ApplicationError("NOT_FOUND", "Форма недоступна");
  }
  return toPublicForm(queries.toTicketForm(record));
}

/**
 * Публичная отправка формы: проверка значений → единый сценарий создания заявки
 * (источник "form", канал «Форма»). Honeypot обрабатывается до доменных правил.
 */
export async function submitPublicFormScenario(
  slug: string,
  payload: { values: FormSubmissionValues; company?: string },
): Promise<FormSubmissionResult> {
  // Honeypot: заполненное скрытое поле = бот. Отвечаем успехом, ничего не создавая.
  if (payload.company) return { ticketId: 0 };

  const record = await queries.getFormBySlug(slug);
  if (!record || !record.enabled) throw new ApplicationError("NOT_FOUND", "Форма недоступна");
  const form = queries.toTicketForm(record);

  const validation = validateSubmission(form.fields, payload.values);
  if (!validation.ok) {
    throw new FormValidationError(validation.errors);
  }
  const contact = extractContact(form.fields, validation.values);
  const ticket = await createTicket(
    {
      customer: contact.customer,
      subject: composeSubject(form.name, form.fields, validation.values),
      text: composeSubmissionText(form.fields, validation.values),
      channel: "Форма",
      priority: form.priority,
      email: contact.email,
      phone: contact.phone,
    },
    "form",
    { formId: form.id, formName: form.name },
  );
  return { ticketId: ticket.id };
}

export class FormValidationError extends ApplicationError {
  readonly fieldErrors: Record<string, string>;

  constructor(fieldErrors: Record<string, string>) {
    super("VALIDATION_ERROR", "Проверьте поля формы");
    this.fieldErrors = fieldErrors;
  }
}

/**
 * Привязывает загруженные файлы к первому клиентскому сообщению заявки,
 * созданной через форму. Файлы загружаются отдельными запросами после создания заявки.
 */
export async function linkFormAttachmentsScenario(input: { ticketId: number; attachmentIds: number[] }) {
  const db = getDb();
  const [ticket] = await db.select({ id: tickets.id, formId: tickets.formId })
    .from(tickets)
    .where(and(eq(tickets.id, input.ticketId), isNotNull(tickets.formId)))
    .limit(1);
  if (!ticket) throw new ApplicationError("NOT_FOUND", "Заявка формы не найдена");

  const linked = await db.transaction(async (tx) => {
    const [firstClientMessage] = await tx.select({ id: messages.id }).from(messages)
      .where(and(eq(messages.ticketId, ticket.id), eq(messages.kind, "client")))
      .orderBy(asc(messages.id))
      .limit(1);
    if (!firstClientMessage) throw new ApplicationError("NOT_FOUND", "Сообщение заявки не найдено");
    return linkAttachmentsToMessage(tx, {
      ticketId: ticket.id,
      messageId: firstClientMessage.id,
      attachmentIds: input.attachmentIds,
    });
  });
  if (!linked) {
    throw new ApplicationError("CONFLICT", "Файлы уже привязаны или не принадлежат заявке");
  }
  return { linked: linked.length };
}
