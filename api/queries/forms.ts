import { and, count, desc, eq } from "drizzle-orm";
import type { TicketForm } from "@contracts/forms";
import { ticketForms, tickets, type TicketFormRecord } from "../../db/schema";
import { getDb } from "./connection";

export function toTicketForm(record: TicketFormRecord, submissions = 0): TicketForm {
  return {
    id: record.id,
    name: record.name,
    slug: record.slug,
    description: record.description,
    fields: record.fields,
    priority: record.priority,
    enabled: record.enabled,
    version: record.version,
    submissions,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    publishedAt: record.publishedAt?.toISOString() ?? null,
  };
}

export async function listForms(): Promise<TicketForm[]> {
  const db = getDb();
  const [forms, counts] = await Promise.all([
    db.select().from(ticketForms).orderBy(desc(ticketForms.updatedAt)),
    db.select({ formId: tickets.formId, total: count() }).from(tickets).groupBy(tickets.formId),
  ]);
  const submissionsByForm = new Map(counts.map((row) => [row.formId, row.total]));
  return forms.map((form) => toTicketForm(form, submissionsByForm.get(form.id) ?? 0));
}

export async function getForm(id: number) {
  const [record] = await getDb().select().from(ticketForms).where(eq(ticketForms.id, id)).limit(1);
  return record ?? null;
}

export async function getFormBySlug(slug: string) {
  const [record] = await getDb().select().from(ticketForms).where(eq(ticketForms.slug, slug)).limit(1);
  return record ?? null;
}

export async function slugExists(slug: string) {
  const [record] = await getDb().select({ id: ticketForms.id }).from(ticketForms).where(eq(ticketForms.slug, slug)).limit(1);
  return Boolean(record);
}

export async function insertForm(input: {
  name: string;
  slug: string;
  description: string;
  fields: TicketFormRecord["fields"];
  priority: TicketFormRecord["priority"];
}) {
  const [result] = await getDb().insert(ticketForms).values(input).$returningId();
  const record = await getForm(result.id);
  if (!record) throw new Error("Form insert did not return a record");
  return record;
}

/** Условное обновление по версии. Возвращает null при конфликте или отсутствии формы. */
export async function updateForm(
  id: number,
  expectedVersion: number,
  patch: Partial<Pick<TicketFormRecord, "name" | "description" | "fields" | "priority">>,
) {
  const result = await getDb().update(ticketForms)
    .set({ ...patch, version: expectedVersion + 1 })
    .where(and(eq(ticketForms.id, id), eq(ticketForms.version, expectedVersion)));
  // drizzle/mysql2 возвращает ResultSetHeader; affectedRows = 0 при конфликте версии
  if ((result as unknown as [{ affectedRows: number }])[0]?.affectedRows === 0) return null;
  return getForm(id);
}

/** Публикация/снятие с публикации — тоже условное обновление по версии. */
export async function setFormEnabled(id: number, expectedVersion: number, enabled: boolean, now: Date) {
  const result = await getDb().update(ticketForms)
    .set({
      enabled,
      version: expectedVersion + 1,
      publishedAt: enabled ? now : undefined,
    })
    .where(and(eq(ticketForms.id, id), eq(ticketForms.version, expectedVersion)));
  if ((result as unknown as [{ affectedRows: number }])[0]?.affectedRows === 0) return null;
  return getForm(id);
}
