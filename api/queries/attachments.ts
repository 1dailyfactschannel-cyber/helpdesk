import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { TicketAttachment } from "@contracts/attachments";
import type { IncomingChannelAttachment } from "@contracts/integrations";
import {
  channelAccounts,
  channelEvents,
  messages,
  ticketAttachments,
  tickets,
  type ChannelAccountRecord,
  type ChannelEventRecord,
  type TicketAttachmentRecord,
} from "../../db/schema";
import { getDb } from "./connection";
import type { TicketTransaction } from "./tickets";

type Db = ReturnType<typeof getDb> | TicketTransaction;

export function toTicketAttachment(record: TicketAttachmentRecord): TicketAttachment {
  return {
    id: record.id,
    ticketId: record.ticketId,
    messageId: record.messageId,
    name: record.name,
    mimeType: record.mimeType,
    size: record.size,
    kind: record.kind as TicketAttachment["kind"],
    status: record.status === "ready" ? "ready" : record.status === "failed" ? "failed" : "pending",
    error: record.error,
    createdAt: record.createdAt.toISOString(),
  };
}

export async function ticketExists(ticketId: number, db: Db = getDb()) {
  const [row] = await db.select({ id: tickets.id }).from(tickets).where(eq(tickets.id, ticketId)).limit(1);
  return Boolean(row);
}

export async function insertUploadedAttachment(input: {
  ticketId: number;
  storageKey: string;
  name: string;
  mimeType: string;
  size: number;
  kind: TicketAttachment["kind"];
}) {
  const [result] = await getDb().insert(ticketAttachments).values({ ...input, status: "ready" });
  const [record] = await getDb().select().from(ticketAttachments).where(eq(ticketAttachments.id, result.insertId)).limit(1);
  if (!record) throw new Error("Attachment insert did not return a record");
  return toTicketAttachment(record);
}

export async function getTicketAttachment(id: number) {
  const [record] = await getDb().select().from(ticketAttachments).where(eq(ticketAttachments.id, id)).limit(1);
  return record ?? null;
}

export async function listTicketAttachments(ticketIds: number[], db: Db = getDb()) {
  if (ticketIds.length === 0) return [];
  return db.select().from(ticketAttachments)
    .where(inArray(ticketAttachments.ticketId, ticketIds))
    .orderBy(asc(ticketAttachments.id));
}

export async function listDeliveryAttachments(ids: number[]) {
  if (ids.length === 0) return [];
  return getDb().select().from(ticketAttachments).where(and(
    inArray(ticketAttachments.id, ids),
    eq(ticketAttachments.status, "ready"),
  )).orderBy(asc(ticketAttachments.id));
}

export async function linkAttachmentsToMessage(
  tx: Db,
  input: { ticketId: number; messageId: number; attachmentIds?: number[] },
) {
  const ids = [...new Set(input.attachmentIds ?? [])];
  if (ids.length === 0) return [] as TicketAttachmentRecord[];
  const owned = await tx.select().from(ticketAttachments).where(and(
    inArray(ticketAttachments.id, ids),
    eq(ticketAttachments.ticketId, input.ticketId),
    eq(ticketAttachments.status, "ready"),
    isNull(ticketAttachments.messageId),
  ));
  if (owned.length !== ids.length) return null;
  await tx.update(ticketAttachments).set({ messageId: input.messageId })
    .where(and(inArray(ticketAttachments.id, ids), isNull(ticketAttachments.messageId)));
  await tx.update(messages).set({ attachmentName: owned[0]!.name }).where(eq(messages.id, input.messageId));
  return owned;
}

export async function stageInboundAttachments(
  tx: Db,
  input: { eventId: string; ticketId: number; messageId: number; items: IncomingChannelAttachment[] },
) {
  if (input.items.length === 0) return [] as number[];
  const ids: number[] = [];
  for (const [index, item] of input.items.entries()) {
    const [existing] = await tx.select({ id: ticketAttachments.id }).from(ticketAttachments).where(and(
      eq(ticketAttachments.channelEventId, input.eventId),
      eq(ticketAttachments.attachmentOrdinal, index),
    )).limit(1);
    if (existing) {
      ids.push(existing.id);
      continue;
    }
    const [result] = await tx.insert(ticketAttachments).values({
      ticketId: input.ticketId,
      messageId: input.messageId,
      channelEventId: input.eventId,
      attachmentOrdinal: index,
      name: item.fileName ?? `Вложение ${index + 1}`,
      mimeType: item.mimeType ?? "application/octet-stream",
      size: item.size ?? 0,
      kind: item.kind,
      providerFileId: item.providerFileId ?? item.sourceUrl,
      status: "pending",
    });
    ids.push(result.insertId);
  }
  return ids;
}

export async function listAttachmentRecoveryCandidates(now: Date, limit = 5) {
  return getDb().select({ attachment: ticketAttachments, account: channelAccounts, event: channelEvents })
    .from(ticketAttachments)
    .innerJoin(channelEvents, eq(channelEvents.id, ticketAttachments.channelEventId))
    .innerJoin(channelAccounts, eq(channelAccounts.id, channelEvents.accountId))
    .where(and(
      or(
        and(eq(ticketAttachments.status, "pending"), lt(ticketAttachments.attemptCount, ticketAttachments.maxAttempts)),
        and(eq(ticketAttachments.status, "failed"), lt(ticketAttachments.nextAttemptAt, now), lt(ticketAttachments.attemptCount, ticketAttachments.maxAttempts)),
      ),
      or(isNull(ticketAttachments.nextAttemptAt), lt(ticketAttachments.nextAttemptAt, now)),
    ))
    .orderBy(asc(ticketAttachments.id))
    .limit(limit);
}

export async function claimAttachmentForRecovery(id: number, now: Date) {
  const [result] = await getDb().update(ticketAttachments).set({
    status: "processing",
    claimedAt: now,
    attemptCount: sql`${ticketAttachments.attemptCount} + 1`,
    error: null,
  }).where(and(
    eq(ticketAttachments.id, id),
    inArray(ticketAttachments.status, ["pending", "failed"]),
    lt(ticketAttachments.attemptCount, ticketAttachments.maxAttempts),
    or(isNull(ticketAttachments.nextAttemptAt), lt(ticketAttachments.nextAttemptAt, now)),
  ));
  return Number(result.affectedRows) === 1;
}

export async function completeAttachmentRecovery(id: number, input: {
  storageKey: string;
  name: string;
  mimeType: string;
  size: number;
}) {
  await getDb().update(ticketAttachments).set({
    ...input,
    status: "ready",
    error: null,
    claimedAt: null,
    nextAttemptAt: null,
  }).where(and(eq(ticketAttachments.id, id), eq(ticketAttachments.status, "processing")));
}

export async function failAttachmentRecovery(id: number, error: string, retryAt: Date | null) {
  await getDb().update(ticketAttachments).set({
    status: "failed",
    error: error.slice(0, 300),
    claimedAt: null,
    nextAttemptAt: retryAt,
  }).where(and(eq(ticketAttachments.id, id), eq(ticketAttachments.status, "processing")));
}

export async function releaseStaleAttachmentClaims(olderThan: Date) {
  await getDb().update(ticketAttachments).set({ status: "pending", claimedAt: null, nextAttemptAt: new Date() })
    .where(and(eq(ticketAttachments.status, "processing"), lt(ticketAttachments.claimedAt, olderThan)));
}

export type AttachmentRecoveryContext = {
  attachment: TicketAttachmentRecord;
  account: ChannelAccountRecord;
  event: ChannelEventRecord;
};
