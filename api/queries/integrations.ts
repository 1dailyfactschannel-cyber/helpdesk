import { createHash, randomBytes, randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, isNull } from "drizzle-orm";
import {
  apiIdempotencyKeys,
  apiTokens,
  emailDeliveries,
  emailTemplates,
} from "@db/schema";
import type { ApiTokenRecord, EmailTemplateRecord } from "@db/schema";
import type {
  ApiScope,
  ApiToken,
  CreatedApiToken,
  EmailTemplate,
} from "@contracts/integrations";
import { getDb } from "./connection";
import { getSmtpStatus, sendSmtpMail } from "../mail";

export function hashApiToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function toApiToken(record: ApiTokenRecord): ApiToken {
  return {
    id: record.id,
    name: record.name,
    prefix: record.prefix,
    scopes: record.scopes,
    created: record.createdAt.toISOString(),
    expires: record.expiresAt.toISOString(),
    lastUsed: record.lastUsedAt?.toISOString() ?? null,
  };
}

function toEmailTemplate(record: EmailTemplateRecord): EmailTemplate {
  return {
    id: record.id,
    name: record.name,
    subject: record.subject,
    body: record.body,
    version: record.version,
    updatedAt: record.updatedAt.toISOString(),
  };
}

export async function listApiTokens() {
  const records = await getDb().select().from(apiTokens)
    .where(isNull(apiTokens.revokedAt))
    .orderBy(desc(apiTokens.createdAt), desc(apiTokens.id));
  return records.map(toApiToken);
}

export async function createApiToken(input: {
  name: string;
  scopes: ApiScope[];
  expiresInDays: number;
}): Promise<CreatedApiToken> {
  const secret = randomBytes(32).toString("base64url");
  const token = `hd_live_${secret}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + input.expiresInDays * 86_400_000);
  const prefix = `${token.slice(0, 16)}••••`;
  const [created] = await getDb().insert(apiTokens).values({
    name: input.name,
    prefix,
    tokenHash: hashApiToken(token),
    scopes: input.scopes,
    expiresAt,
    createdAt: now,
  }).$returningId();
  const [record] = await getDb().select().from(apiTokens).where(eq(apiTokens.id, created.id)).limit(1);
  if (!record) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Токен создан, но не найден" });
  return { token, item: toApiToken(record) };
}

export async function revokeApiToken(id: number) {
  const db = getDb();
  const [record] = await db.select().from(apiTokens)
    .where(and(eq(apiTokens.id, id), isNull(apiTokens.revokedAt)))
    .limit(1);
  if (!record) throw new TRPCError({ code: "NOT_FOUND", message: "Активный токен не найден" });
  await db.update(apiTokens).set({ revokedAt: new Date() }).where(eq(apiTokens.id, id));
  return { ok: true as const };
}

export async function authenticateApiToken(token: string) {
  const [record] = await getDb().select().from(apiTokens)
    .where(eq(apiTokens.tokenHash, hashApiToken(token)))
    .limit(1);
  if (!record || record.revokedAt) return null;
  if (record.expiresAt.getTime() <= Date.now()) return null;
  const now = new Date();
  await getDb().update(apiTokens).set({ lastUsedAt: now }).where(eq(apiTokens.id, record.id));
  return { ...record, lastUsedAt: now };
}

export async function getApiIdempotency(tokenId: number, key: string) {
  const [record] = await getDb().select().from(apiIdempotencyKeys)
    .where(and(eq(apiIdempotencyKeys.tokenId, tokenId), eq(apiIdempotencyKeys.key, key)))
    .limit(1);
  return record ?? null;
}

export async function reserveApiIdempotency(tokenId: number, key: string, requestHash: string) {
  const [created] = await getDb().insert(apiIdempotencyKeys).values({
    tokenId,
    key,
    requestHash,
  }).$returningId();
  return created.id;
}

export async function completeApiIdempotency(id: number, responseStatus: number, responseBody: unknown) {
  await getDb().update(apiIdempotencyKeys).set({ responseStatus, responseBody })
    .where(eq(apiIdempotencyKeys.id, id));
}

export async function releaseApiIdempotency(id: number) {
  await getDb().delete(apiIdempotencyKeys).where(eq(apiIdempotencyKeys.id, id));
}

export async function listEmailTemplates() {
  const records = await getDb().select().from(emailTemplates).orderBy(emailTemplates.name);
  return records.map(toEmailTemplate);
}

export async function createEmailTemplate(input: { name: string; subject: string; body: string }) {
  const id = `tpl_${randomUUID()}`;
  const now = new Date();
  await getDb().insert(emailTemplates).values({ id, ...input, version: 1, createdAt: now, updatedAt: now });
  const [record] = await getDb().select().from(emailTemplates).where(eq(emailTemplates.id, id)).limit(1);
  if (!record) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Шаблон создан, но не найден" });
  return toEmailTemplate(record);
}

export async function updateEmailTemplate(
  id: string,
  expectedVersion: number,
  input: { name: string; subject: string; body: string },
) {
  const db = getDb();
  const [current] = await db.select().from(emailTemplates).where(eq(emailTemplates.id, id)).limit(1);
  if (!current) throw new TRPCError({ code: "NOT_FOUND", message: "Шаблон не найден" });
  if (current.version !== expectedVersion) {
    throw new TRPCError({ code: "CONFLICT", message: "Шаблон изменён в другой сессии. Обновите страницу перед сохранением." });
  }
  const [result] = await db.update(emailTemplates).set({
    ...input,
    version: current.version + 1,
    updatedAt: new Date(),
  }).where(and(eq(emailTemplates.id, id), eq(emailTemplates.version, expectedVersion)));
  if (result.affectedRows !== 1) {
    throw new TRPCError({ code: "CONFLICT", message: "Шаблон изменён в другой сессии. Обновите страницу перед сохранением." });
  }
  const [record] = await db.select().from(emailTemplates).where(eq(emailTemplates.id, id)).limit(1);
  if (!record) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Сохранённый шаблон не найден" });
  return toEmailTemplate(record);
}

const previewVariables: Record<string, string> = {
  "client.name": "Анна Смирнова",
  "ticket.id": "1842",
  "ticket.group": "Поддержка продукта",
  "ticket.url": "https://support.example.ru/tickets/1842",
  "agent.name": "Алексей Морозов",
  "reply.text": "Мы проверили обращение и уже работаем над решением.",
  "sla.first_response": "30 минут",
  "csat.url": "https://support.example.ru/csat/1842",
};

export function renderEmailTemplate(value: string) {
  return value.replace(/{{\s*([\w.]+)\s*}}/g, (match, key: string) => previewVariables[key] ?? match);
}

function mailErrorMessage(error: unknown) {
  const smtpUrl = process.env.SMTP_URL;
  let message = error instanceof Error ? error.message : String(error);
  if (smtpUrl) message = message.replaceAll(smtpUrl, "<SMTP_URL>");
  message = message.replace(/(smtps?:\/\/)([^\s/@]+)@/gi, "$1<redacted>@");
  return message.slice(0, 1000);
}

export async function sendTestEmail(templateId: string, recipient: string) {
  const db = getDb();
  const [template] = await db.select().from(emailTemplates).where(eq(emailTemplates.id, templateId)).limit(1);
  if (!template) throw new TRPCError({ code: "NOT_FOUND", message: "Шаблон не найден" });
  const subject = renderEmailTemplate(template.subject);
  const body = renderEmailTemplate(template.body);
  const now = new Date();
  try {
    const result = await sendSmtpMail({ to: recipient, subject, text: body });
    const [delivery] = await db.insert(emailDeliveries).values({
      templateId,
      recipient,
      subject,
      body,
      status: "sent",
      providerMessageId: result.messageId ?? null,
      createdAt: now,
      sentAt: new Date(),
    }).$returningId();
    return {
      deliveryId: delivery.id,
      messageId: result.messageId,
      response: result.response,
    };
  } catch (error) {
    const safeError = mailErrorMessage(error);
    await db.insert(emailDeliveries).values({
      templateId,
      recipient,
      subject,
      body,
      status: "failed",
      error: safeError,
      createdAt: now,
    });
    if (error instanceof TRPCError) throw error;
    throw new TRPCError({ code: "BAD_REQUEST", message: `SMTP не принял письмо: ${safeError}` });
  }
}

export { getSmtpStatus };
