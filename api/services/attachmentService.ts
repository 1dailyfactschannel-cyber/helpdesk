import type { ChannelProvider } from "@contracts/channels";
import { ApplicationError } from "../applicationError";
import { decryptChannelToken } from "../channelCrypto";
import { attachmentKind, safeFileName, validateAttachmentPolicy } from "../integrations/media";
import { normalizeChannelEvent } from "../integrations/normalizers";
import { ProviderRequestError, type ChannelProviderAdapter } from "../integrations/types";
import { log } from "../lib/logger";
import { storage } from "../lib/storage";
import * as queries from "../queries/attachments";

export async function uploadTicketAttachment(input: {
  ticketId: number;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
}) {
  if (!Number.isInteger(input.ticketId) || input.ticketId <= 0 || !(await queries.ticketExists(input.ticketId))) {
    throw new ApplicationError("NOT_FOUND", "Заявка не найдена");
  }
  const name = safeFileName(input.fileName);
  const mimeType = (input.mimeType || "application/octet-stream").split(";")[0]!.slice(0, 160);
  validateAttachmentPolicy({ name, mimeType, size: input.bytes.byteLength });
  let saved: Awaited<ReturnType<typeof storage.uploadFile>>;
  try {
    saved = await storage.uploadFile({
      fileContent: input.bytes,
      fileName: `tickets/${input.ticketId}/${name}`,
      contentType: mimeType,
    });
  } catch {
    throw new ApplicationError("PRECONDITION_FAILED", "Файл не принят хранилищем. Проверьте доступность сервиса и повторите загрузку");
  }
  try {
    return await queries.insertUploadedAttachment({
      ticketId: input.ticketId,
      storageKey: saved.key,
      name,
      mimeType,
      size: input.bytes.byteLength,
      kind: attachmentKind(mimeType, name),
    });
  } catch (error) {
    try { await storage.deleteFile({ fileKey: saved.key }); } catch { /* Orphan cleanup is retried operationally. */ }
    throw error;
  }
}

export async function getTicketAttachmentUrl(id: number) {
  const attachment = await queries.getTicketAttachment(id);
  if (!attachment) throw new ApplicationError("NOT_FOUND", "Вложение не найдено");
  if (attachment.status !== "ready" || !attachment.storageKey) {
    throw new ApplicationError("PRECONDITION_FAILED", attachment.status === "failed"
      ? "Файл не удалось обработать. Дождитесь повторной попытки или запросите его у клиента снова"
      : "Файл ещё обрабатывается");
  }
  const result = await storage.getPresignedUrl({ key: attachment.storageKey, download: attachment.kind !== "photo" });
  return { url: result.url, name: attachment.name, mimeType: attachment.mimeType };
}

export async function recoverChannelAttachments(
  adapterFor: (provider: ChannelProvider) => ChannelProviderAdapter,
  now = new Date(),
) {
  await queries.releaseStaleAttachmentClaims(new Date(now.getTime() - 120_000));
  const candidates = await queries.listAttachmentRecoveryCandidates(now, 5);
  for (const context of candidates) {
    const { attachment, account, event } = context;
    if (!(await queries.claimAttachmentForRecovery(attachment.id, now))) continue;
    try {
      const normalized = normalizeChannelEvent(account.provider, event.payload);
      const source = normalized.message?.attachments[attachment.attachmentOrdinal ?? -1];
      if (!source) throw new ProviderRequestError("Описание вложения отсутствует в исходном событии", 400);
      const adapter = adapterFor(account.provider);
      const downloaded = await adapter.downloadAttachment(decryptChannelToken(account.tokenCiphertext), source);
      const name = safeFileName(downloaded.fileName, attachment.name);
      const mimeType = (downloaded.mimeType || attachment.mimeType).split(";")[0]!.slice(0, 160);
      validateAttachmentPolicy({ name, mimeType, size: downloaded.bytes.byteLength });
      const saved = await storage.uploadFile({
        fileContent: downloaded.bytes,
        fileName: `tickets/${attachment.ticketId}/${event.id}/${name}`,
        contentType: mimeType,
      });
      await queries.completeAttachmentRecovery(attachment.id, {
        storageKey: saved.key,
        name,
        mimeType,
        size: downloaded.bytes.byteLength,
      });
    } catch (error) {
      const attempts = attachment.attemptCount + 1;
      const retryable = error instanceof ApplicationError
        ? false
        : !(error instanceof ProviderRequestError) || error.retryable;
      const retryAt = retryable && attempts < attachment.maxAttempts
        ? new Date(now.getTime() + Math.min(300_000, 5_000 * 2 ** Math.max(0, attempts - 1)) + (error instanceof ProviderRequestError ? (error.retryAfterSeconds ?? 0) * 1000 : 0))
        : null;
      const message = error instanceof ProviderRequestError || error instanceof ApplicationError
        ? error.message
        : "Хранилище или провайдер временно недоступны";
      await queries.failAttachmentRecovery(attachment.id, message, retryAt);
      log.error("channel attachment processing deferred", { attachmentId: attachment.id, retryable: retryAt !== null });
    }
  }
}
