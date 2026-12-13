import type {
  CreatedWebhookSubscription,
  WebhookDelivery,
  WebhookDeliveryAttempt,
  WebhookDeliveryDetails,
  WebhookEventType,
  WebhookStatus,
  WebhookSubscription,
} from "@contracts/integrations";
import type {
  WebhookDeliveryAttemptRecord,
  WebhookDeliveryRecord,
  WebhookEventRecord,
  WebhookSubscriptionRecord,
} from "@db/schema";
import { ApplicationError } from "../applicationError";
import { log } from "../lib/logger";
import {
  createWebhookSecret,
  decryptWebhookSecret,
  encryptWebhookSecret,
  getWebhookEncryptionStatus,
  signWebhookPayload,
  validateWebhookTarget,
} from "../webhookCrypto";
import * as queries from "../queries/webhooks";

export const WEBHOOK_MAX_ATTEMPTS = 5;
const RETRY_DELAYS_MS = [5_000, 30_000, 120_000, 600_000, 1_800_000];
const REQUEST_TIMEOUT_MS = 8_000;
const STUCK_DELIVERY_MS = 30_000;
const WORKER_INTERVAL_MS = 2_000;
const inFlight = new Set<number>();

type DeliveryContext = NonNullable<Awaited<ReturnType<typeof queries.getWebhookDeliveryContext>>>;

function toSubscription(
  record: WebhookSubscriptionRecord,
  lastDelivery: WebhookDeliveryRecord | null,
): WebhookSubscription {
  return {
    id: record.id,
    name: record.name,
    url: record.url,
    secretPrefix: record.secretPrefix,
    events: record.events,
    enabled: record.enabled,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    lastDeliveryAt: lastDelivery?.lastAttemptAt?.toISOString() ?? null,
    lastDeliveryStatus: lastDelivery?.status ?? null,
  };
}

function toDelivery(context: DeliveryContext): WebhookDelivery {
  const { delivery, event, subscription } = context;
  return {
    id: delivery.id,
    eventId: delivery.eventId,
    subscriptionId: delivery.subscriptionId,
    subscriptionName: subscription.name,
    eventType: event.type,
    ticketId: event.ticketId,
    status: delivery.status,
    attemptCount: delivery.attemptCount,
    maxAttempts: delivery.maxAttempts,
    responseStatus: delivery.responseStatus,
    lastError: delivery.lastError,
    nextAttemptAt: delivery.nextAttemptAt.toISOString(),
    lastAttemptAt: delivery.lastAttemptAt?.toISOString() ?? null,
    deliveredAt: delivery.deliveredAt?.toISOString() ?? null,
    createdAt: delivery.createdAt.toISOString(),
  };
}

function toAttempt(record: WebhookDeliveryAttemptRecord): WebhookDeliveryAttempt {
  return {
    id: record.id,
    attemptNumber: record.attemptNumber,
    status: record.status,
    responseStatus: record.responseStatus,
    error: record.error,
    durationMs: record.durationMs,
    attemptedAt: record.attemptedAt.toISOString(),
  };
}

function eventBody(event: WebhookEventRecord) {
  return {
    id: event.id,
    type: event.type,
    occurredAt: event.createdAt.toISOString(),
    data: event.payload,
  };
}

async function requireSubscription(id: number) {
  const record = await queries.getWebhookSubscription(id);
  if (!record) throw new ApplicationError("NOT_FOUND", "Webhook-подписка не найдена");
  return record;
}

async function subscriptionWithDelivery(record: WebhookSubscriptionRecord) {
  const latest = await queries.getLatestWebhookDeliveryForSubscription(record.id);
  return toSubscription(record, latest);
}

async function requireDeliveryContext(id: number) {
  const context = await queries.getWebhookDeliveryContext(id);
  if (!context) throw new ApplicationError("NOT_FOUND", "Доставка Webhook не найдена");
  return context;
}

export function getWebhookStatus(): WebhookStatus {
  return {
    ...getWebhookEncryptionStatus(),
    worker: "database-backed",
    signature: "HMAC-SHA256",
    maxAttempts: WEBHOOK_MAX_ATTEMPTS,
  };
}

export async function listWebhookSubscriptions() {
  const records = await queries.listWebhookSubscriptions();
  return Promise.all(records.map(subscriptionWithDelivery));
}

export async function createWebhookSubscription(input: {
  name: string;
  url: string;
  events: WebhookEventType[];
}): Promise<CreatedWebhookSubscription> {
  const secret = createWebhookSecret();
  const now = new Date();
  const id = await queries.insertWebhookSubscription({
    name: input.name,
    url: validateWebhookTarget(input.url),
    secretCiphertext: encryptWebhookSecret(secret),
    secretPrefix: `${secret.slice(0, 14)}…`,
    events: input.events,
    now,
  });
  return { secret, item: await subscriptionWithDelivery(await requireSubscription(id)) };
}

export async function setWebhookSubscriptionEnabled(id: number, enabled: boolean) {
  await requireSubscription(id);
  await queries.updateWebhookSubscription(id, { enabled });
  return subscriptionWithDelivery(await requireSubscription(id));
}

export async function rotateWebhookSubscriptionSecret(id: number): Promise<CreatedWebhookSubscription> {
  await requireSubscription(id);
  const secret = createWebhookSecret();
  await queries.updateWebhookSubscription(id, {
    secretCiphertext: encryptWebhookSecret(secret),
    secretPrefix: `${secret.slice(0, 14)}…`,
  });
  return { secret, item: await subscriptionWithDelivery(await requireSubscription(id)) };
}

export async function listWebhookDeliveries(limit = 50) {
  const records = await queries.listRecentWebhookDeliveries(limit);
  return records.map(toDelivery);
}

export async function getWebhookDeliveryDetails(id: number): Promise<WebhookDeliveryDetails> {
  const context = await requireDeliveryContext(id);
  const attempts = await queries.listWebhookDeliveryAttempts(id);
  return {
    item: toDelivery(context),
    payload: eventBody(context.event),
    attempts: attempts.map(toAttempt),
  };
}

function scheduleDelivery(id: number) {
  void dispatchWebhookDelivery(id);
}

export async function publishWebhookEvent(eventId: string) {
  const event = await queries.getWebhookEvent(eventId);
  if (!event) throw new ApplicationError("NOT_FOUND", "Событие Webhook не найдено");
  if (event.processedAt) return [];

  const [subscriptions, existing] = await Promise.all([
    queries.listEnabledWebhookSubscriptions(),
    queries.listDeliveryIdsForEvent(eventId),
  ]);
  const now = new Date();
  const missing = subscriptions.filter((subscription) => (
    subscription.events.includes(event.type) && !existing.has(subscription.id)
  ));
  const deliveryIds = await queries.insertWebhookDeliveries(missing.map((subscription) => ({
    eventId,
    subscriptionId: subscription.id,
    nextAttemptAt: now,
    createdAt: now,
    updatedAt: now,
  })));
  await queries.markWebhookEventProcessed(eventId, now);
  deliveryIds.forEach(scheduleDelivery);
  return deliveryIds;
}

function retryAt(attemptNumber: number, now: Date) {
  const delay = RETRY_DELAYS_MS[Math.min(Math.max(attemptNumber - 1, 0), RETRY_DELAYS_MS.length - 1)];
  return new Date(now.getTime() + delay);
}

function sanitizedDeliveryError(error: unknown) {
  if (error instanceof ApplicationError) return error.message;
  if (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name)) {
    return `Приёмник не ответил за ${REQUEST_TIMEOUT_MS / 1000} секунд`;
  }
  return "Сетевой сбой, DNS-ошибка или недействительный TLS-сертификат";
}

async function recordOutcome(input: {
  context: DeliveryContext;
  attemptNumber: number;
  responseStatus: number | null;
  error: string | null;
  retryable: boolean;
  durationMs: number;
  attemptedAt: Date;
}) {
  const { context, attemptNumber, responseStatus, error, retryable, durationMs, attemptedAt } = input;
  const success = responseStatus !== null && responseStatus >= 200 && responseStatus < 300;
  const shouldRetry = !success && retryable && attemptNumber < context.delivery.maxAttempts;
  await queries.recordWebhookAttempt({
    deliveryId: context.delivery.id,
    attemptNumber,
    outcome: success ? "success" : "failed",
    responseStatus,
    error,
    durationMs,
    attemptedAt,
    deliveryStatus: success ? "delivered" : shouldRetry ? "retrying" : "dead_letter",
    nextAttemptAt: success || !shouldRetry ? attemptedAt : retryAt(attemptNumber, attemptedAt),
    deliveredAt: success ? attemptedAt : null,
  });
}

export async function dispatchWebhookDelivery(id: number) {
  if (inFlight.has(id)) return;
  inFlight.add(id);
  try {
    const context = await queries.getWebhookDeliveryContext(id);
    if (!context || !context.subscription.enabled || context.subscription.revokedAt) return;
    if (!["pending", "retrying"].includes(context.delivery.status)) return;

    const claimedAt = new Date();
    const claimed = await queries.claimWebhookDelivery(id, context.delivery.attemptCount, claimedAt);
    if (!claimed) return;
    const attemptNumber = context.delivery.attemptCount + 1;
    const rawBody = JSON.stringify(eventBody(context.event));
    const timestamp = String(Math.floor(claimedAt.getTime() / 1000));

    let outcome: {
      responseStatus: number | null;
      error: string | null;
      retryable: boolean;
      attemptedAt: Date;
    };
    try {
      const secret = decryptWebhookSecret(context.subscription.secretCiphertext);
      const response = await fetch(context.subscription.url, {
        method: "POST",
        body: rawBody,
        redirect: "manual",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "User-Agent": "Helpdesk-Webhooks/1.0",
          "X-Helpdesk-Event": context.event.type,
          "X-Helpdesk-Event-Id": context.event.id,
          "X-Helpdesk-Delivery-Id": String(id),
          "X-Helpdesk-Timestamp": timestamp,
          "X-Helpdesk-Signature": signWebhookPayload(secret, timestamp, rawBody),
          "X-Correlation-Id": context.event.id,
        },
      });
      void response.body?.cancel().catch(() => undefined);
      const success = response.status >= 200 && response.status < 300;
      const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
      outcome = {
        responseStatus: response.status,
        error: success ? null : !retryable
          ? `Приёмник вернул HTTP ${response.status}; постоянная ошибка`
          : attemptNumber < context.delivery.maxAttempts
            ? `Приёмник вернул HTTP ${response.status}; запланирован повтор`
            : `Приёмник вернул HTTP ${response.status}; попытки исчерпаны`,
        retryable,
        attemptedAt: new Date(),
      };
    } catch (error) {
      outcome = {
        responseStatus: null,
        error: sanitizedDeliveryError(error),
        retryable: true,
        attemptedAt: new Date(),
      };
    }
    await recordOutcome({
      context,
      attemptNumber,
      ...outcome,
      durationMs: outcome.attemptedAt.getTime() - claimedAt.getTime(),
    });
  } catch (error) {
    log.error("webhook delivery failed before outcome recording", {
      deliveryId: id,
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    inFlight.delete(id);
  }
}

export async function retryWebhookDelivery(id: number) {
  const context = await requireDeliveryContext(id);
  if (!context.subscription.enabled || context.subscription.revokedAt) {
    throw new ApplicationError("CONFLICT", "Включите подписку перед повторной доставкой");
  }
  if (context.delivery.status === "sending") {
    throw new ApplicationError("CONFLICT", "Доставка уже выполняется");
  }
  const now = new Date();
  const maxAttempts = context.delivery.attemptCount + WEBHOOK_MAX_ATTEMPTS;
  const reset = await queries.resetWebhookDeliveryForRetry(id, now, maxAttempts);
  if (!reset) throw new ApplicationError("CONFLICT", "Состояние доставки изменилось. Обновите журнал.");
  await dispatchWebhookDelivery(id);
  return (await getWebhookDeliveryDetails(id)).item;
}

export async function dispatchDueWebhookDeliveries() {
  const due = await queries.listDueWebhookDeliveries(new Date(), 20);
  await Promise.all(due.map((delivery) => dispatchWebhookDelivery(delivery.id)));
}

async function publishUnprocessedEvents(limit: number) {
  const events = await queries.listUnprocessedWebhookEvents(limit);
  for (const event of events) await publishWebhookEvent(event.id);
}

async function recoverInterruptedDeliveries() {
  const cutoff = new Date(Date.now() - STUCK_DELIVERY_MS);
  const stuck = await queries.listStuckWebhookDeliveries(cutoff);
  for (const delivery of stuck) {
    const attemptedAt = new Date();
    const attemptNumber = Math.max(1, delivery.attemptCount);
    const shouldRetry = attemptNumber < delivery.maxAttempts;
    await queries.recordWebhookAttempt({
      deliveryId: delivery.id,
      attemptNumber,
      outcome: "failed",
      responseStatus: null,
      error: "Доставка прервана перезапуском сервера",
      durationMs: 0,
      attemptedAt,
      deliveryStatus: shouldRetry ? "retrying" : "dead_letter",
      nextAttemptAt: attemptedAt,
      deliveredAt: null,
    });
  }
}

let workerTimer: ReturnType<typeof setInterval> | null = null;
let workerRunning = false;

export function startWebhookWorker() {
  if (workerTimer) return () => undefined;
  const tick = async () => {
    if (workerRunning) return;
    workerRunning = true;
    try {
      await publishUnprocessedEvents(20);
      await dispatchDueWebhookDeliveries();
    } catch (error) {
      log.error("webhook worker tick failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      workerRunning = false;
    }
  };

  void (async () => {
    try {
      await recoverInterruptedDeliveries();
    } catch (error) {
      log.error("webhook startup recovery failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    await tick();
  })();
  workerTimer = setInterval(() => void tick(), WORKER_INTERVAL_MS);
  workerTimer.unref();
  return () => {
    if (workerTimer) clearInterval(workerTimer);
    workerTimer = null;
  };
}
