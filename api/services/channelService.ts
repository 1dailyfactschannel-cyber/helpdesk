import type {
  ChannelAccount,
  ChannelDelivery,
  ChannelEvent,
  ChannelOverview,
  ChannelProvider,
} from "@contracts/channels";
import type { ChannelAccountRecord } from "@db/schema";
import { ApplicationError } from "../applicationError";
import {
  channelTokenPrefix,
  createChannelWebhookSecret,
  decryptChannelToken,
  encryptChannelToken,
  getChannelEncryptionStatus,
  hashChannelWebhookSecret,
  verifyChannelWebhookSecret,
  isPublicHttpsCallback,
  validateCallbackBase,
} from "../channelCrypto";
import { createMaxAdapter } from "../integrations/max";
import { normalizeChannelEvent } from "../integrations/normalizers";
import { createTelegramAdapter } from "../integrations/telegram";
import { channelProviderTokenIssue } from "../validation/channels";
import { ProviderRequestError } from "../integrations/types";
import type { ChannelProviderAdapter } from "../integrations/types";
import { log } from "../lib/logger";
import * as queries from "../queries/channels";
import { publishWebhookEvent } from "./webhookService";
import { channelBotHook } from "./botService";
import { recoverChannelAttachments } from "./attachmentService";
import { listDeliveryAttachments, toTicketAttachment } from "../queries/attachments";
import { storage } from "../lib/storage";

export const CHANNEL_MAX_ATTEMPTS = 5;
const RETRY_DELAYS_MS = [5_000, 30_000, 120_000, 600_000, 1_800_000];
const STUCK_PROCESSING_MS = 30_000;
const WORKER_INTERVAL_MS = 2_000;
const eventInFlight = new Set<string>();
const deliveryInFlight = new Set<number>();

const telegramAdapter = createTelegramAdapter();
const maxAdapter = createMaxAdapter();

function adapterFor(provider: ChannelProvider): ChannelProviderAdapter {
  return provider === "Telegram" ? telegramAdapter : maxAdapter;
}

function toAccount(record: ChannelAccountRecord): ChannelAccount {
  return {
    id: record.id,
    provider: record.provider,
    name: record.name,
    tokenPrefix: record.tokenPrefix,
    callbackUrl: record.callbackUrl,
    externalId: record.externalId,
    externalName: record.externalName,
    externalUsername: record.externalUsername,
    enabled: record.enabled,
    registrationStatus: record.registrationStatus,
    lastError: record.lastError,
    lastCheckedAt: record.lastCheckedAt?.toISOString() ?? null,
    lastEventAt: record.lastEventAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

async function requireAccount(id: number) {
  const account = await queries.getChannelAccount(id);
  if (!account) throw new ApplicationError("NOT_FOUND", "Подключение канала не найдено");
  return account;
}

async function accountDto(id: number) {
  return toAccount(await requireAccount(id));
}

export async function getChannelOverview(): Promise<ChannelOverview> {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return {
    ...getChannelEncryptionStatus(),
    worker: "database-backed",
    maxAttempts: CHANNEL_MAX_ATTEMPTS,
    ...await queries.getChannelOverviewCounts(today),
  };
}

export async function listChannelAccounts() {
  return (await queries.listChannelAccounts()).map(toAccount);
}

export async function listChannelEvents(limit = 50): Promise<ChannelEvent[]> {
  const rows = await queries.listRecentChannelEvents(limit);
  return rows.map(({ event, account }) => ({
    id: event.id,
    accountId: account.id,
    accountName: account.name,
    provider: account.provider,
    externalEventId: event.externalEventId,
    updateType: event.updateType,
    status: event.status,
    attemptCount: event.attemptCount,
    maxAttempts: event.maxAttempts,
    ticketId: event.ticketId,
    messageId: event.messageId,
    error: event.error,
    nextAttemptAt: event.nextAttemptAt.toISOString(),
    receivedAt: event.receivedAt.toISOString(),
    processedAt: event.processedAt?.toISOString() ?? null,
  }));
}

type DeliveryContext = NonNullable<Awaited<ReturnType<typeof queries.getChannelDeliveryContext>>>;

function toDelivery({ delivery, account }: DeliveryContext): ChannelDelivery {
  return {
    id: delivery.id,
    accountId: account.id,
    accountName: account.name,
    provider: account.provider,
    ticketId: delivery.ticketId,
    messageId: delivery.messageId,
    text: delivery.text,
    status: delivery.status,
    attemptCount: delivery.attemptCount,
    maxAttempts: delivery.maxAttempts,
    responseStatus: delivery.responseStatus,
    providerMessageId: delivery.providerMessageId,
    lastError: delivery.lastError,
    nextAttemptAt: delivery.nextAttemptAt.toISOString(),
    lastAttemptAt: delivery.lastAttemptAt?.toISOString() ?? null,
    deliveredAt: delivery.deliveredAt?.toISOString() ?? null,
    createdAt: delivery.createdAt.toISOString(),
  };
}

export async function listChannelDeliveries(limit = 50): Promise<ChannelDelivery[]> {
  return (await queries.listRecentChannelDeliveries(limit)).map(toDelivery);
}

function providerError(error: unknown) {
  if (error instanceof ProviderRequestError) return error.message;
  if (error instanceof ApplicationError) return error.message;
  return "Не удалось выполнить запрос к провайдеру. Проверьте сеть, TLS и параметры канала";
}

async function registerWithProvider(id: number) {
  const account = await requireAccount(id);
  const now = new Date();
  if (!isPublicHttpsCallback(account.callbackUrl)) {
    await queries.updateChannelAccount(id, {
      enabled: false,
      registrationStatus: "requires_https",
      lastError: "Для регистрации webhook нужен публичный HTTPS-адрес приложения на порту 443",
      lastCheckedAt: now,
    });
    return accountDto(id);
  }
  try {
    const token = decryptChannelToken(account.tokenCiphertext);
    const secret = createChannelWebhookSecret();
    await adapterFor(account.provider).registerWebhook(token, account.callbackUrl, secret);
    await queries.updateChannelAccount(id, {
      webhookSecretHash: hashChannelWebhookSecret(secret),
      enabled: true,
      registrationStatus: "connected",
      lastError: null,
      lastCheckedAt: now,
    });
  } catch (error) {
    await queries.updateChannelAccount(id, {
      enabled: false,
      registrationStatus: "error",
      lastError: providerError(error),
      lastCheckedAt: now,
    });
  }
  return accountDto(id);
}

export async function createChannelAccount(input: {
  provider: ChannelProvider;
  name: string;
  token: string;
  publicBaseUrl: string;
}) {
  const callbackBase = validateCallbackBase(input.publicBaseUrl);
  const provisionalSecret = createChannelWebhookSecret();
  const id = await queries.insertChannelAccount({
    provider: input.provider,
    name: input.name,
    tokenCiphertext: encryptChannelToken(input.token),
    tokenPrefix: channelTokenPrefix(input.token),
    webhookSecretHash: hashChannelWebhookSecret(provisionalSecret),
    callbackUrl: `${callbackBase}/api/channels/webhook/pending`,
    now: new Date(),
  });
  const callbackUrl = `${callbackBase}/api/channels/webhook/${id}`;
  await queries.updateChannelAccount(id, { callbackUrl });
  try {
    const profile = await adapterFor(input.provider).getProfile(input.token);
    await queries.updateChannelAccount(id, {
      externalId: profile.id,
      externalName: profile.name,
      externalUsername: profile.username,
      lastError: null,
      lastCheckedAt: new Date(),
    });
    return await registerWithProvider(id);
  } catch (error) {
    await queries.updateChannelAccount(id, {
      enabled: false,
      registrationStatus: "error",
      lastError: providerError(error),
      lastCheckedAt: new Date(),
    });
    return accountDto(id);
  }
}

export async function checkChannelAccount(id: number) {
  const account = await requireAccount(id);
  const now = new Date();
  try {
    const token = decryptChannelToken(account.tokenCiphertext);
    const adapter = adapterFor(account.provider);
    const [profile, subscription] = await Promise.all([adapter.getProfile(token), adapter.getSubscription(token, account.callbackUrl)]);
    const matches = subscription.registered && subscription.url === account.callbackUrl;
    await queries.updateChannelAccount(id, {
      externalId: profile.id,
      externalName: profile.name,
      externalUsername: profile.username,
      enabled: matches ? account.enabled : false,
      registrationStatus: matches ? (account.enabled ? "connected" : "disabled") : isPublicHttpsCallback(account.callbackUrl) ? "error" : "requires_https",
      lastError: matches ? null : "Webhook не зарегистрирован или указывает на другой адрес. Включите канал для повторной регистрации",
      lastCheckedAt: now,
    });
  } catch (error) {
    await queries.updateChannelAccount(id, {
      registrationStatus: "error",
      lastError: providerError(error),
      lastCheckedAt: now,
    });
  }
  return accountDto(id);
}

export async function setChannelAccountEnabled(id: number, enabled: boolean) {
  const account = await requireAccount(id);
  if (enabled) return registerWithProvider(id);
  await queries.updateChannelAccount(id, {
    enabled: false,
    registrationStatus: "disabled",
    lastError: null,
    lastCheckedAt: new Date(),
  });
  try {
    await adapterFor(account.provider).unregisterWebhook(decryptChannelToken(account.tokenCiphertext), account.callbackUrl);
  } catch (error) {
    await queries.updateChannelAccount(id, {
      registrationStatus: "error",
      lastError: `Канал отключён локально, но провайдер не подтвердил удаление webhook: ${providerError(error)}`,
    });
  }
  return accountDto(id);
}

export async function updateChannelToken(id: number, token: string) {
  const account = await requireAccount(id);
  const tokenIssue = channelProviderTokenIssue(account.provider, token);
  if (tokenIssue) throw new ApplicationError("VALIDATION_ERROR", tokenIssue);
  try {
    const profile = await adapterFor(account.provider).getProfile(token);
    await queries.updateChannelAccount(id, {
      tokenCiphertext: encryptChannelToken(token),
      tokenPrefix: channelTokenPrefix(token),
      externalId: profile.id,
      externalName: profile.name,
      externalUsername: profile.username,
      registrationStatus: "pending",
      lastError: null,
      lastCheckedAt: new Date(),
    });
    return account.enabled ? registerWithProvider(id) : accountDto(id);
  } catch (error) {
    await queries.updateChannelAccount(id, { registrationStatus: "error", lastError: providerError(error), lastCheckedAt: new Date() });
    return accountDto(id);
  }
}

function scheduleEvent(id: string) {
  const timer = setTimeout(() => void processChannelEvent(id), 0);
  timer.unref();
}

export async function receiveAuthenticatedChannelEvent(
  accountId: number,
  secrets: { telegram?: string; max?: string },
  payload: unknown,
) {
  const account = await requireAccount(accountId);
  const presented = account.provider === "Telegram" ? secrets.telegram : secrets.max;
  if (!verifyChannelWebhookSecret(account.webhookSecretHash, presented)) {
    throw new ApplicationError("FORBIDDEN", "Неверный секрет webhook");
  }
  if (!account.enabled) return { disabled: true as const, event: null, duplicate: false };
  const result = await receiveChannelEvent(accountId, payload);
  return { disabled: false as const, ...result };
}

export async function receiveChannelEvent(accountId: number, payload: unknown) {
  const account = await requireAccount(accountId);
  const normalized = normalizeChannelEvent(account.provider, payload);
  const existing = await queries.findChannelEventByExternal(accountId, normalized.externalEventId);
  if (existing) {
    if (["received", "retrying"].includes(existing.status)) scheduleEvent(existing.id);
    return { event: existing, duplicate: true };
  }
  try {
    const event = await queries.insertChannelEvent({
      accountId,
      externalEventId: normalized.externalEventId,
      updateType: normalized.updateType,
      payload,
      now: new Date(),
    });
    scheduleEvent(event.id);
    return { event, duplicate: false };
  } catch (error) {
    // A concurrent callback may win the unique(account_id, external_event_id) race.
    const duplicate = await queries.findChannelEventByExternal(accountId, normalized.externalEventId);
    if (!duplicate) throw error;
    return { event: duplicate, duplicate: true };
  }
}

function retryAt(attemptNumber: number, now: Date, retryAfterSeconds?: number | null) {
  const backoff = RETRY_DELAYS_MS[Math.min(Math.max(attemptNumber - 1, 0), RETRY_DELAYS_MS.length - 1)];
  const delay = retryAfterSeconds ? Math.max(backoff, retryAfterSeconds * 1000) : backoff;
  return new Date(now.getTime() + delay);
}

function processingError(error: unknown) {
  return error instanceof ApplicationError ? error.message : "Не удалось нормализовать событие или обновить заявку. Запланирован повтор";
}

export async function processChannelEvent(id: string) {
  if (eventInFlight.has(id)) return;
  eventInFlight.add(id);
  try {
    const event = await queries.getChannelEvent(id);
    if (!event || !["received", "retrying"].includes(event.status)) return;
    if (event.nextAttemptAt.getTime() > Date.now()) return;
    const account = await requireAccount(event.accountId);
    if (!account.enabled) {
      await queries.ignoreChannelEvent(id, "Событие пропущено: канал отключён", new Date());
      return;
    }
    if (!(await queries.claimChannelEvent(id, event.attemptCount, new Date()))) return;
    const attemptNumber = event.attemptCount + 1;
    try {
      const normalized = normalizeChannelEvent(account.provider, event.payload);
      if (normalized.message?.kind === "button" && normalized.message.callbackData) {
        const label = await queries.resolveChannelButtonLabel(
          account.id,
          normalized.message.externalChatId,
          normalized.message.callbackData,
        );
        if (label) normalized.message.text = label;
      }
      const result = await queries.processChannelEventRecord(event, account, normalized, channelBotHook());
      for (const webhookEventId of result.webhookEventIds) {
        try {
          await publishWebhookEvent(webhookEventId);
        } catch (error) {
          log.error("channel webhook publication deferred", {
            eventId: id,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      for (const deliveryId of result.deliveryIds) {
        await dispatchChannelDelivery(deliveryId);
      }
    } catch (error) {
      const now = new Date();
      const shouldRetry = attemptNumber < event.maxAttempts;
      await queries.failChannelEvent({
        id,
        status: shouldRetry ? "retrying" : "dead_letter",
        error: processingError(error),
        nextAttemptAt: shouldRetry ? retryAt(attemptNumber, now) : now,
        now,
      });
      log.error("channel event processing failed", {
        eventId: id,
        attempt: attemptNumber,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  } catch (error) {
    log.error("channel event failed before processing", {
      eventId: id,
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    eventInFlight.delete(id);
  }
}

export async function dispatchChannelDelivery(id: number) {
  if (deliveryInFlight.has(id)) return;
  deliveryInFlight.add(id);
  try {
    const context = await queries.getChannelDeliveryContext(id);
    if (!context || !context.account.enabled || !["pending", "retrying"].includes(context.delivery.status)) return;
    if (context.delivery.nextAttemptAt.getTime() > Date.now()) return;
    const claimedAt = new Date();
    if (!(await queries.claimChannelDelivery(id, context.delivery.attemptCount, claimedAt))) return;
    const attemptNumber = context.delivery.attemptCount + 1;
    let outcome: {
      status: "delivered" | "retrying" | "dead_letter";
      responseStatus: number | null;
      providerMessageId: string | null;
      error: string | null;
      nextAttemptAt: Date;
      deliveredAt: Date | null;
      now: Date;
    };
    try {
      const token = decryptChannelToken(context.account.tokenCiphertext);
      const adapter = adapterFor(context.account.provider);
      const chatId = context.conversation.externalChatId;
      const userId = chatId.startsWith("user:") ? chatId.slice(5) : chatId;
      const attachmentIds = context.delivery.attachmentIds ?? [];
      const attachments = await listDeliveryAttachments(attachmentIds);
      if (attachments.length !== attachmentIds.length) {
        throw new ProviderRequestError("Не все вложения готовы к доставке", 503);
      }
      if (attachments.length > 1) {
        throw new ProviderRequestError("В текущей версии допустимо одно вложение на сообщение", 400);
      }
      let result;
      if (attachments.length === 1) {
        const attachment = attachments[0]!;
        if (!attachment.storageKey) throw new ProviderRequestError("У вложения отсутствует ключ хранилища", 503);
        const bytes = await storage.readFile({ fileKey: attachment.storageKey });
        result = await adapter.sendAttachment(token, {
          chatId,
          userId,
          caption: context.delivery.text,
          attachment: toTicketAttachment(attachment),
          bytes,
        });
      } else {
        result = await adapter.sendMessage(token, {
          chatId,
          userId,
          text: context.delivery.text,
          buttons: context.delivery.buttons ?? [],
        });
      }
      outcome = {
        status: "delivered",
        responseStatus: result.responseStatus,
        providerMessageId: result.providerMessageId,
        error: null,
        nextAttemptAt: new Date(),
        deliveredAt: new Date(),
        now: new Date(),
      };
    } catch (error) {
      const now = new Date();
      const retryable = error instanceof ProviderRequestError ? error.retryable : true;
      const shouldRetry = retryable && attemptNumber < context.delivery.maxAttempts;
      outcome = {
        status: shouldRetry ? "retrying" : "dead_letter",
        responseStatus: error instanceof ProviderRequestError ? error.status : null,
        providerMessageId: null,
        error: providerError(error),
        nextAttemptAt: shouldRetry
          ? retryAt(attemptNumber, now, error instanceof ProviderRequestError ? error.retryAfterSeconds : null)
          : now,
        deliveredAt: null,
        now,
      };
    }
    await queries.recordChannelDeliveryOutcome({
      id,
      ...outcome,
      activity: {
        ticketId: context.delivery.ticketId,
        provider: context.account.provider,
        attempt: attemptNumber,
        maxAttempts: context.delivery.maxAttempts,
      },
    });
  } catch (error) {
    log.error("channel delivery failed before outcome recording", {
      deliveryId: id,
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    deliveryInFlight.delete(id);
  }
}

export async function retryChannelDelivery(id: number) {
  const context = await queries.getChannelDeliveryContext(id);
  if (!context) throw new ApplicationError("NOT_FOUND", "Исходящее сообщение не найдено");
  if (!context.account.enabled) throw new ApplicationError("CONFLICT", "Включите канал перед повторной отправкой");
  if (context.delivery.status === "sending") throw new ApplicationError("CONFLICT", "Сообщение уже отправляется");
  if (context.delivery.status !== "dead_letter") {
    throw new ApplicationError("CONFLICT", "Ручной повтор доступен только для сообщений в dead letter");
  }
  const now = new Date();
  const maxAttempts = context.delivery.attemptCount + CHANNEL_MAX_ATTEMPTS;
  if (!(await queries.resetChannelDeliveryForRetry(id, now, maxAttempts, {
    ticketId: context.delivery.ticketId,
    provider: context.account.provider,
  }))) {
    throw new ApplicationError("CONFLICT", "Состояние доставки изменилось. Обновите журнал");
  }
  await dispatchChannelDelivery(id);
  const updated = await queries.getChannelDeliveryContext(id);
  if (!updated) throw new ApplicationError("NOT_FOUND", "Исходящее сообщение не найдено");
  return toDelivery(updated);
}

async function recoverInterruptedWork() {
  const cutoff = new Date(Date.now() - STUCK_PROCESSING_MS);
  const [events, deliveries] = await Promise.all([
    queries.listStuckChannelEvents(cutoff),
    queries.listStuckChannelDeliveries(cutoff),
  ]);
  const now = new Date();
  for (const event of events) {
    await queries.recoverChannelEvent(event.id, event.attemptCount < event.maxAttempts ? "retrying" : "dead_letter", now);
  }
  for (const delivery of deliveries) {
    await queries.recoverChannelDelivery(delivery.id, delivery.attemptCount < delivery.maxAttempts ? "retrying" : "dead_letter", now);
  }
}

let workerTimer: ReturnType<typeof setInterval> | null = null;
let workerRunning = false;

export function startChannelWorker() {
  if (workerTimer) return () => undefined;
  const tick = async () => {
    if (workerRunning) return;
    workerRunning = true;
    try {
      const now = new Date();
      const [events, deliveries] = await Promise.all([
        queries.listDueChannelEvents(now, 20),
        queries.listDueChannelDeliveries(now, 20),
      ]);
      for (const event of events) await processChannelEvent(event.id);
      await recoverChannelAttachments(adapterFor, now);
      for (const delivery of deliveries) await dispatchChannelDelivery(delivery.id);
    } catch (error) {
      log.error("channel worker tick failed", { error: error instanceof Error ? error.message : String(error) });
    } finally {
      workerRunning = false;
    }
  };
  void (async () => {
    try {
      await recoverInterruptedWork();
    } catch (error) {
      log.error("channel startup recovery failed", { error: error instanceof Error ? error.message : String(error) });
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
