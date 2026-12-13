import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, gte, inArray, lte } from "drizzle-orm";
import {
  channelAccounts,
  channelConversations,
  channelDeliveries,
  channelEvents,
  channelIdentities,
  contacts,
} from "@db/schema";
import type { ChannelAccountRecord, ChannelEventRecord } from "@db/schema";
import type { ChannelProvider } from "@contracts/channels";
import type { BotButton } from "@contracts/bots";
import type { IncomingChannelMessage, NormalizedChannelEvent } from "../integrations/normalizers";
import { getDb } from "./connection";
import { addInboundTicketMessage, createTicketRecordInTransaction } from "./tickets";
import { stageInboundAttachments } from "./attachments";
import { insertTicketEvent } from "./ticketEvents";
import { deliveryOutcomeText, deliveryQueuedText, deliveryRetryRequestedText } from "../domain/ticketActivity";
import type { TicketTransaction } from "./tickets";

type Transaction = TicketTransaction;

export interface ChannelInboundContext {
  eventId: string;
  account: ChannelAccountRecord;
  conversationId: number;
  ticketId: number;
  incoming: IncomingChannelMessage;
}

export interface ChannelInboundHookResult {
  webhookEventIds: string[];
  deliveryIds: number[];
}

export type ChannelInboundHook = (
  tx: Transaction,
  context: ChannelInboundContext,
) => Promise<ChannelInboundHookResult | null>;

// MySQL TIMESTAMP has second precision. New and explicitly released work is
// already due, so keep it just before the current second to avoid a rounding-
// dependent delay when dispatch starts immediately after commit.
function immediateAttemptAt(now: Date) {
  return new Date(now.getTime() - 1_000);
}

export async function insertChannelAccount(input: {
  provider: ChannelProvider;
  name: string;
  tokenCiphertext: string;
  tokenPrefix: string;
  webhookSecretHash: string;
  callbackUrl: string;
  now: Date;
}) {
  const [created] = await getDb().insert(channelAccounts).values({
    ...input,
    enabled: false,
    registrationStatus: "pending",
    createdAt: input.now,
    updatedAt: input.now,
  }).$returningId();
  return created.id;
}

export async function getChannelAccount(id: number) {
  const [record] = await getDb().select().from(channelAccounts).where(eq(channelAccounts.id, id)).limit(1);
  return record ?? null;
}

export async function listChannelAccounts() {
  return getDb().select().from(channelAccounts).orderBy(desc(channelAccounts.createdAt), desc(channelAccounts.id));
}

export async function updateChannelAccount(id: number, patch: Partial<Pick<ChannelAccountRecord,
  "tokenCiphertext" | "tokenPrefix" | "webhookSecretHash" | "externalId" | "externalName" | "externalUsername" |
  "enabled" | "registrationStatus" | "lastError" | "lastCheckedAt" | "lastEventAt" | "callbackUrl"
>>) {
  await getDb().update(channelAccounts).set({ ...patch, updatedAt: new Date() }).where(eq(channelAccounts.id, id));
}

export async function findChannelEventByExternal(accountId: number, externalEventId: string) {
  const [record] = await getDb().select().from(channelEvents).where(and(
    eq(channelEvents.accountId, accountId),
    eq(channelEvents.externalEventId, externalEventId),
  )).limit(1);
  return record ?? null;
}

export async function insertChannelEvent(input: {
  accountId: number;
  externalEventId: string;
  updateType: string;
  payload: unknown;
  now: Date;
}) {
  const id = `che_${randomUUID()}`;
  await getDb().insert(channelEvents).values({
    id,
    accountId: input.accountId,
    externalEventId: input.externalEventId,
    updateType: input.updateType,
    payload: input.payload,
    status: "received",
    nextAttemptAt: immediateAttemptAt(input.now),
    receivedAt: input.now,
    updatedAt: input.now,
  });
  const [record] = await getDb().select().from(channelEvents).where(eq(channelEvents.id, id)).limit(1);
  return record;
}

export async function getChannelEvent(id: string) {
  const [record] = await getDb().select().from(channelEvents).where(eq(channelEvents.id, id)).limit(1);
  return record ?? null;
}

export async function listDueChannelEvents(now: Date, limit = 20) {
  return getDb().select().from(channelEvents)
    .where(and(inArray(channelEvents.status, ["received", "retrying"]), lte(channelEvents.nextAttemptAt, now)))
    .orderBy(asc(channelEvents.nextAttemptAt), asc(channelEvents.receivedAt))
    .limit(limit);
}

export async function listStuckChannelEvents(cutoff: Date, limit = 50) {
  return getDb().select().from(channelEvents)
    .where(and(eq(channelEvents.status, "processing"), lte(channelEvents.updatedAt, cutoff)))
    .orderBy(asc(channelEvents.updatedAt))
    .limit(limit);
}

export async function claimChannelEvent(id: string, expectedAttemptCount: number, now: Date) {
  const [result] = await getDb().update(channelEvents).set({
    status: "processing",
    attemptCount: expectedAttemptCount + 1,
    error: null,
    updatedAt: now,
  }).where(and(
    eq(channelEvents.id, id),
    inArray(channelEvents.status, ["received", "retrying"]),
    eq(channelEvents.attemptCount, expectedAttemptCount),
    lte(channelEvents.nextAttemptAt, now),
  ));
  return result.affectedRows === 1;
}

export async function ignoreChannelEvent(id: string, reason: string, now: Date) {
  await getDb().update(channelEvents).set({
    status: "ignored",
    error: reason,
    processedAt: now,
    updatedAt: now,
  }).where(eq(channelEvents.id, id));
}

export async function failChannelEvent(input: {
  id: string;
  status: "retrying" | "dead_letter";
  error: string;
  nextAttemptAt: Date;
  now: Date;
}) {
  await getDb().update(channelEvents).set({
    status: input.status,
    error: input.error.slice(0, 500),
    nextAttemptAt: input.nextAttemptAt,
    updatedAt: input.now,
  }).where(eq(channelEvents.id, input.id));
}

export async function recoverChannelEvent(id: string, status: "retrying" | "dead_letter", now: Date) {
  await getDb().update(channelEvents).set({
    status,
    error: "Обработка прервана перезапуском сервера",
    nextAttemptAt: now,
    updatedAt: now,
  }).where(eq(channelEvents.id, id));
}

function ticketSubject(message: IncomingChannelMessage) {
  const firstLine = message.text.split(/\r?\n/)[0].trim();
  return (firstLine || "Обращение из мессенджера").slice(0, 160);
}

export async function processChannelEventRecord(
  event: ChannelEventRecord,
  account: ChannelAccountRecord,
  normalized: NormalizedChannelEvent,
  inboundHook?: ChannelInboundHook,
) {
  const now = new Date();
  return getDb().transaction(async (tx) => {
    if (!normalized.message) {
      await tx.update(channelEvents).set({
        status: "ignored",
        error: normalized.ignoreReason,
        ticketId: null,
        messageId: null,
        processedAt: now,
        updatedAt: now,
      }).where(eq(channelEvents.id, event.id));
      await tx.update(channelAccounts).set({ lastEventAt: now, updatedAt: now }).where(eq(channelAccounts.id, account.id));
      return { ticketId: null, messageId: null, webhookEventIds: [] as string[], deliveryIds: [] as number[] };
    }

    const incoming = normalized.message;
    let [identity] = await tx.select().from(channelIdentities).where(and(
      eq(channelIdentities.provider, account.provider),
      eq(channelIdentities.externalUserId, incoming.externalUserId),
    )).limit(1);
    if (!identity) {
      const [existingContact] = incoming.handle
        ? await tx.select().from(contacts).where(eq(contacts.messengerHandle, incoming.handle)).limit(1)
        : [];
      let contactId = existingContact?.id;
      if (!contactId) {
        const displayName = incoming.displayName.slice(0, 160);
        const initials = displayName.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase() || "К";
        const [createdContact] = await tx.insert(contacts).values({
          name: displayName,
          initials,
          messengerHandle: incoming.handle,
          createdAt: now,
          updatedAt: now,
        }).$returningId();
        contactId = createdContact.id;
      } else if (!existingContact.messengerHandle && incoming.handle) {
        await tx.update(contacts).set({ messengerHandle: incoming.handle, updatedAt: now }).where(eq(contacts.id, contactId));
      }
      const [createdIdentity] = await tx.insert(channelIdentities).values({
        provider: account.provider,
        externalUserId: incoming.externalUserId,
        contactId,
        displayName: incoming.displayName.slice(0, 160),
        handle: incoming.handle,
        metadata: incoming.metadata,
        lastSeenAt: now,
        createdAt: now,
        updatedAt: now,
      }).$returningId();
      [identity] = await tx.select().from(channelIdentities).where(eq(channelIdentities.id, createdIdentity.id)).limit(1);
    } else {
      await tx.update(channelIdentities).set({
        displayName: incoming.displayName.slice(0, 160),
        handle: incoming.handle,
        metadata: incoming.metadata,
        lastSeenAt: now,
        updatedAt: now,
      }).where(eq(channelIdentities.id, identity.id));
    }
    if (!identity) throw new Error("Не удалось сохранить канальную идентичность клиента");

    const [existingConversation] = await tx.select().from(channelConversations).where(and(
      eq(channelConversations.accountId, account.id),
      eq(channelConversations.externalChatId, incoming.externalChatId),
    )).limit(1);
    let ticketId: number;
    let messageId: number;
    let conversationId: number;
    let webhookEventIds: string[];
    if (existingConversation) {
      ticketId = existingConversation.ticketId;
      conversationId = existingConversation.id;
      const added = await addInboundTicketMessage(tx, ticketId, {
        author: incoming.displayName.slice(0, 160),
        text: incoming.text,
        attachmentName: incoming.attachmentName,
        now,
      });
      messageId = added.messageId;
      webhookEventIds = [added.eventId];
      await tx.update(channelConversations).set({
        identityId: identity.id,
        metadata: incoming.metadata,
        lastMessageAt: now,
        updatedAt: now,
      }).where(eq(channelConversations.id, existingConversation.id));
    } else {
      const created = await createTicketRecordInTransaction(tx, {
        customer: incoming.displayName.slice(0, 160),
        subject: ticketSubject(incoming),
        text: incoming.text,
        channel: account.provider,
        priority: "Средний",
        handle: incoming.handle ?? undefined,
      }, "channel", { contactId: identity.contactId, unread: 1, now, attachmentName: incoming.attachmentName ?? undefined });
      ticketId = created.id;
      messageId = created.messageId;
      webhookEventIds = [created.eventId];
      const [createdConversation] = await tx.insert(channelConversations).values({
        accountId: account.id,
        identityId: identity.id,
        ticketId,
        externalChatId: incoming.externalChatId,
        metadata: incoming.metadata,
        lastMessageAt: now,
        createdAt: now,
        updatedAt: now,
      }).$returningId();
      conversationId = createdConversation.id;
    }

    const attachmentIds = await stageInboundAttachments(tx, {
      eventId: event.id,
      ticketId,
      messageId,
      items: incoming.attachments,
    });

    const hookResult = inboundHook
      ? await inboundHook(tx, { eventId: event.id, account, conversationId, ticketId, incoming })
      : null;
    if (hookResult) webhookEventIds.push(...hookResult.webhookEventIds);

    await tx.update(channelEvents).set({
      status: "processed",
      error: null,
      ticketId,
      messageId,
      processedAt: now,
      updatedAt: now,
    }).where(eq(channelEvents.id, event.id));
    await tx.update(channelAccounts).set({ lastEventAt: now, updatedAt: now }).where(eq(channelAccounts.id, account.id));
    return { ticketId, messageId, attachmentIds, webhookEventIds, deliveryIds: hookResult?.deliveryIds ?? [] };
  });
}

const eventSelection = { event: channelEvents, account: channelAccounts };

export async function listRecentChannelEvents(limit = 50) {
  return getDb().select(eventSelection).from(channelEvents)
    .innerJoin(channelAccounts, eq(channelEvents.accountId, channelAccounts.id))
    .orderBy(desc(channelEvents.receivedAt), desc(channelEvents.id))
    .limit(limit);
}

export async function stageChannelDelivery(
  tx: Pick<Transaction, "select" | "insert">,
  context: { ticketId: number; messageId: number; text: string; now: Date; attachmentIds?: number[] },
  buttons: BotButton[] = [],
) {
  const [conversation] = await tx.select().from(channelConversations)
    .where(eq(channelConversations.ticketId, context.ticketId))
    .limit(1);
  if (!conversation) return null;
  const [created] = await tx.insert(channelDeliveries).values({
    accountId: conversation.accountId,
    conversationId: conversation.id,
    ticketId: context.ticketId,
    messageId: context.messageId,
    text: context.text,
    buttons,
    attachmentIds: context.attachmentIds ?? [],
    status: "pending",
    nextAttemptAt: immediateAttemptAt(context.now),
    createdAt: context.now,
    updatedAt: context.now,
  }).$returningId();
  const [account] = await tx.select({ provider: channelAccounts.provider })
    .from(channelAccounts)
    .where(eq(channelAccounts.id, conversation.accountId))
    .limit(1);
  if (account) {
    await insertTicketEvent(tx, {
      ticketId: context.ticketId,
      type: "delivery",
      actor: "Система",
      text: deliveryQueuedText(account.provider),
      now: context.now,
    });
  }
  return created.id;
}

export async function resolveChannelButtonLabel(accountId: number, externalChatId: string, callbackData: string) {
  const rows = await getDb().select({ buttons: channelDeliveries.buttons }).from(channelDeliveries)
    .innerJoin(channelConversations, eq(channelDeliveries.conversationId, channelConversations.id))
    .where(and(
      eq(channelDeliveries.accountId, accountId),
      eq(channelConversations.externalChatId, externalChatId),
    ))
    .orderBy(desc(channelDeliveries.createdAt), desc(channelDeliveries.id))
    .limit(50);
  for (const row of rows) {
    const button = row.buttons?.find((item) => item.id === callbackData);
    if (button) return button.label;
  }
  return null;
}

const deliverySelection = {
  delivery: channelDeliveries,
  account: channelAccounts,
  conversation: channelConversations,
};

export async function listRecentChannelDeliveries(limit = 50) {
  return getDb().select(deliverySelection).from(channelDeliveries)
    .innerJoin(channelAccounts, eq(channelDeliveries.accountId, channelAccounts.id))
    .innerJoin(channelConversations, eq(channelDeliveries.conversationId, channelConversations.id))
    .orderBy(desc(channelDeliveries.createdAt), desc(channelDeliveries.id))
    .limit(limit);
}

export async function getChannelDeliveryContext(id: number) {
  const [record] = await getDb().select(deliverySelection).from(channelDeliveries)
    .innerJoin(channelAccounts, eq(channelDeliveries.accountId, channelAccounts.id))
    .innerJoin(channelConversations, eq(channelDeliveries.conversationId, channelConversations.id))
    .where(eq(channelDeliveries.id, id))
    .limit(1);
  return record ?? null;
}

export async function listDueChannelDeliveries(now: Date, limit = 20) {
  const rows = await getDb().select({ delivery: channelDeliveries }).from(channelDeliveries)
    .innerJoin(channelAccounts, eq(channelDeliveries.accountId, channelAccounts.id))
    .where(and(
      inArray(channelDeliveries.status, ["pending", "retrying"]),
      lte(channelDeliveries.nextAttemptAt, now),
      eq(channelAccounts.enabled, true),
    ))
    .orderBy(asc(channelDeliveries.nextAttemptAt), asc(channelDeliveries.id))
    .limit(limit);
  return rows.map((row) => row.delivery);
}

export async function listStuckChannelDeliveries(cutoff: Date, limit = 50) {
  return getDb().select().from(channelDeliveries)
    .where(and(eq(channelDeliveries.status, "sending"), lte(channelDeliveries.updatedAt, cutoff)))
    .orderBy(asc(channelDeliveries.updatedAt), asc(channelDeliveries.id))
    .limit(limit);
}

export async function claimChannelDelivery(id: number, expectedAttemptCount: number, now: Date) {
  const [result] = await getDb().update(channelDeliveries).set({
    status: "sending",
    attemptCount: expectedAttemptCount + 1,
    lastAttemptAt: now,
    updatedAt: now,
  }).where(and(
    eq(channelDeliveries.id, id),
    inArray(channelDeliveries.status, ["pending", "retrying"]),
    eq(channelDeliveries.attemptCount, expectedAttemptCount),
    lte(channelDeliveries.nextAttemptAt, now),
  ));
  return result.affectedRows === 1;
}

export async function recordChannelDeliveryOutcome(input: {
  id: number;
  status: "delivered" | "retrying" | "dead_letter";
  responseStatus: number | null;
  providerMessageId: string | null;
  error: string | null;
  nextAttemptAt: Date;
  deliveredAt: Date | null;
  now: Date;
  activity?: {
    ticketId: number;
    provider: ChannelProvider;
    attempt: number;
    maxAttempts: number;
  };
}) {
  await getDb().transaction(async (tx) => {
    await tx.update(channelDeliveries).set({
      status: input.status,
      responseStatus: input.responseStatus,
      providerMessageId: input.providerMessageId,
      lastError: input.error?.slice(0, 500) ?? null,
      nextAttemptAt: input.nextAttemptAt,
      deliveredAt: input.deliveredAt,
      updatedAt: input.now,
    }).where(eq(channelDeliveries.id, input.id));
    if (input.activity) {
      await insertTicketEvent(tx, {
        ticketId: input.activity.ticketId,
        type: "delivery",
        actor: input.activity.provider,
        text: deliveryOutcomeText({
          outcome: input.status,
          provider: input.activity.provider,
          attempt: input.activity.attempt,
          maxAttempts: input.activity.maxAttempts,
          error: input.error,
        }),
        now: input.now,
      });
    }
  });
}

export async function resetChannelDeliveryForRetry(
  id: number,
  now: Date,
  maxAttempts: number,
  activity?: { ticketId: number; provider: ChannelProvider },
) {
  return getDb().transaction(async (tx) => {
    const [result] = await tx.update(channelDeliveries).set({
      status: "pending",
      maxAttempts,
      responseStatus: null,
      lastError: null,
      nextAttemptAt: immediateAttemptAt(now),
      deliveredAt: null,
      updatedAt: now,
    }).where(and(
      eq(channelDeliveries.id, id),
      inArray(channelDeliveries.status, ["pending", "retrying", "delivered", "dead_letter"]),
    ));
    if (result.affectedRows !== 1) return false;
    if (activity) {
      await insertTicketEvent(tx, {
        ticketId: activity.ticketId,
        type: "delivery",
        actor: "Алексей Морозов",
        text: deliveryRetryRequestedText(activity.provider),
        now,
      });
    }
    return true;
  });
}

export async function recoverChannelDelivery(id: number, status: "retrying" | "dead_letter", now: Date) {
  await getDb().update(channelDeliveries).set({
    status,
    lastError: "Доставка прервана перезапуском сервера",
    nextAttemptAt: now,
    deliveredAt: null,
    updatedAt: now,
  }).where(eq(channelDeliveries.id, id));
}

export async function getChannelOverviewCounts(today: Date) {
  const db = getDb();
  const [accounts] = await db.select({ value: count() }).from(channelAccounts);
  const [active] = await db.select({ value: count() }).from(channelAccounts).where(eq(channelAccounts.enabled, true));
  const [inbound] = await db.select({ value: count() }).from(channelEvents).where(gte(channelEvents.receivedAt, today));
  const [outbound] = await db.select({ value: count() }).from(channelDeliveries).where(gte(channelDeliveries.createdAt, today));
  const [failed] = await db.select({ value: count() }).from(channelDeliveries).where(inArray(channelDeliveries.status, ["retrying", "dead_letter"]));
  return {
    accounts: accounts.value,
    activeAccounts: active.value,
    inboundToday: inbound.value,
    outboundToday: outbound.value,
    failedDeliveries: failed.value,
  };
}
