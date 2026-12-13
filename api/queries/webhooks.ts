import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, lte } from "drizzle-orm";
import {
  webhookDeliveries,
  webhookDeliveryAttempts,
  webhookEvents,
  webhookSubscriptions,
} from "@db/schema";
import type { WebhookEventType } from "@contracts/integrations";
import { getDb } from "./connection";

type Database = ReturnType<typeof getDb>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type EventWriter = Pick<Transaction, "insert">;

export async function stageWebhookEvent(
  tx: EventWriter,
  type: WebhookEventType,
  ticketId: number,
  payload: unknown,
  now: Date,
) {
  const id = `evt_${randomUUID()}`;
  await tx.insert(webhookEvents).values({ id, type, ticketId, payload, createdAt: now });
  return id;
}

export async function getWebhookEvent(id: string) {
  const [record] = await getDb().select().from(webhookEvents).where(eq(webhookEvents.id, id)).limit(1);
  return record ?? null;
}

export async function listUnprocessedWebhookEvents(limit = 50) {
  return getDb().select().from(webhookEvents)
    .where(isNull(webhookEvents.processedAt))
    .orderBy(asc(webhookEvents.createdAt))
    .limit(limit);
}

export async function listEnabledWebhookSubscriptions() {
  return getDb().select().from(webhookSubscriptions)
    .where(and(eq(webhookSubscriptions.enabled, true), isNull(webhookSubscriptions.revokedAt)));
}

export async function listWebhookSubscriptions() {
  return getDb().select().from(webhookSubscriptions)
    .where(isNull(webhookSubscriptions.revokedAt))
    .orderBy(desc(webhookSubscriptions.createdAt), desc(webhookSubscriptions.id));
}

export async function getWebhookSubscription(id: number) {
  const [record] = await getDb().select().from(webhookSubscriptions)
    .where(and(eq(webhookSubscriptions.id, id), isNull(webhookSubscriptions.revokedAt)))
    .limit(1);
  return record ?? null;
}

export async function insertWebhookSubscription(input: {
  name: string;
  url: string;
  secretCiphertext: string;
  secretPrefix: string;
  events: WebhookEventType[];
  now: Date;
}) {
  const [created] = await getDb().insert(webhookSubscriptions).values({
    name: input.name,
    url: input.url,
    secretCiphertext: input.secretCiphertext,
    secretPrefix: input.secretPrefix,
    events: input.events,
    enabled: true,
    createdAt: input.now,
    updatedAt: input.now,
  }).$returningId();
  return created.id;
}

export async function updateWebhookSubscription(
  id: number,
  patch: Partial<{
    enabled: boolean;
    secretCiphertext: string;
    secretPrefix: string;
    revokedAt: Date | null;
  }>,
) {
  await getDb().update(webhookSubscriptions).set({ ...patch, updatedAt: new Date() })
    .where(eq(webhookSubscriptions.id, id));
}

export async function listDeliveryIdsForEvent(eventId: string) {
  const rows = await getDb().select({ subscriptionId: webhookDeliveries.subscriptionId })
    .from(webhookDeliveries).where(eq(webhookDeliveries.eventId, eventId));
  return new Set(rows.map((row) => row.subscriptionId));
}

export async function insertWebhookDeliveries(values: Array<{
  eventId: string;
  subscriptionId: number;
  nextAttemptAt: Date;
  createdAt: Date;
  updatedAt: Date;
}>) {
  if (values.length === 0) return [];
  const created = await getDb().insert(webhookDeliveries).values(values).$returningId();
  return created.map((item) => item.id);
}

export async function markWebhookEventProcessed(id: string, now: Date) {
  await getDb().update(webhookEvents).set({ processedAt: now }).where(eq(webhookEvents.id, id));
}

const deliverySelection = {
  delivery: webhookDeliveries,
  event: webhookEvents,
  subscription: webhookSubscriptions,
};

export async function listRecentWebhookDeliveries(limit = 50) {
  return getDb().select(deliverySelection).from(webhookDeliveries)
    .innerJoin(webhookEvents, eq(webhookDeliveries.eventId, webhookEvents.id))
    .innerJoin(webhookSubscriptions, eq(webhookDeliveries.subscriptionId, webhookSubscriptions.id))
    .orderBy(desc(webhookDeliveries.createdAt), desc(webhookDeliveries.id))
    .limit(limit);
}

export async function getWebhookDeliveryContext(id: number) {
  const [record] = await getDb().select(deliverySelection).from(webhookDeliveries)
    .innerJoin(webhookEvents, eq(webhookDeliveries.eventId, webhookEvents.id))
    .innerJoin(webhookSubscriptions, eq(webhookDeliveries.subscriptionId, webhookSubscriptions.id))
    .where(eq(webhookDeliveries.id, id))
    .limit(1);
  return record ?? null;
}

export async function getLatestWebhookDeliveryForSubscription(subscriptionId: number) {
  const [record] = await getDb().select().from(webhookDeliveries)
    .where(eq(webhookDeliveries.subscriptionId, subscriptionId))
    .orderBy(desc(webhookDeliveries.createdAt), desc(webhookDeliveries.id))
    .limit(1);
  return record ?? null;
}

export async function listDueWebhookDeliveries(now: Date, limit = 10) {
  const rows = await getDb().select({ delivery: webhookDeliveries }).from(webhookDeliveries)
    .innerJoin(webhookSubscriptions, eq(webhookDeliveries.subscriptionId, webhookSubscriptions.id))
    .where(and(
      inArray(webhookDeliveries.status, ["pending", "retrying"]),
      lte(webhookDeliveries.nextAttemptAt, now),
      eq(webhookSubscriptions.enabled, true),
      isNull(webhookSubscriptions.revokedAt),
    ))
    .orderBy(asc(webhookDeliveries.nextAttemptAt), asc(webhookDeliveries.id))
    .limit(limit);
  return rows.map((row) => row.delivery);
}

export async function listStuckWebhookDeliveries(cutoff: Date, limit = 50) {
  return getDb().select().from(webhookDeliveries)
    .where(and(
      eq(webhookDeliveries.status, "sending"),
      lte(webhookDeliveries.updatedAt, cutoff),
    ))
    .orderBy(asc(webhookDeliveries.updatedAt), asc(webhookDeliveries.id))
    .limit(limit);
}

export async function claimWebhookDelivery(id: number, expectedAttemptCount: number, now: Date) {
  const [result] = await getDb().update(webhookDeliveries).set({
    status: "sending",
    attemptCount: expectedAttemptCount + 1,
    lastAttemptAt: now,
    updatedAt: now,
  }).where(and(
    eq(webhookDeliveries.id, id),
    inArray(webhookDeliveries.status, ["pending", "retrying"]),
    eq(webhookDeliveries.attemptCount, expectedAttemptCount),
  ));
  return result.affectedRows === 1;
}

export async function recordWebhookAttempt(input: {
  deliveryId: number;
  attemptNumber: number;
  outcome: "success" | "failed";
  responseStatus: number | null;
  error: string | null;
  durationMs: number;
  attemptedAt: Date;
  deliveryStatus: "delivered" | "retrying" | "dead_letter";
  nextAttemptAt: Date;
  deliveredAt: Date | null;
}) {
  await getDb().transaction(async (tx) => {
    await tx.insert(webhookDeliveryAttempts).values({
      deliveryId: input.deliveryId,
      attemptNumber: input.attemptNumber,
      status: input.outcome,
      responseStatus: input.responseStatus,
      error: input.error,
      durationMs: input.durationMs,
      attemptedAt: input.attemptedAt,
    });
    await tx.update(webhookDeliveries).set({
      status: input.deliveryStatus,
      responseStatus: input.responseStatus,
      lastError: input.error,
      nextAttemptAt: input.nextAttemptAt,
      deliveredAt: input.deliveredAt,
      updatedAt: input.attemptedAt,
    }).where(eq(webhookDeliveries.id, input.deliveryId));
  });
}

export async function listWebhookDeliveryAttempts(deliveryId: number) {
  return getDb().select().from(webhookDeliveryAttempts)
    .where(eq(webhookDeliveryAttempts.deliveryId, deliveryId))
    .orderBy(desc(webhookDeliveryAttempts.attemptNumber));
}

export async function resetWebhookDeliveryForRetry(id: number, now: Date, maxAttempts: number) {
  const [result] = await getDb().update(webhookDeliveries).set({
    status: "pending",
    maxAttempts,
    responseStatus: null,
    lastError: null,
    nextAttemptAt: now,
    deliveredAt: null,
    updatedAt: now,
  }).where(and(
    eq(webhookDeliveries.id, id),
    inArray(webhookDeliveries.status, ["pending", "retrying", "delivered", "dead_letter"]),
  ));
  return result.affectedRows === 1;
}
