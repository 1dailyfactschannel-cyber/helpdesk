import { z } from "zod";
import type { ChannelProvider } from "@contracts/channels";
import type { IncomingChannelAttachment } from "@contracts/integrations";
import { ApplicationError } from "../applicationError";

export type { IncomingChannelAttachment } from "@contracts/integrations";

export interface IncomingChannelMessage {
  externalMessageId: string;
  externalUserId: string;
  externalChatId: string;
  displayName: string;
  handle: string | null;
  text: string;
  kind: "text" | "command" | "button";
  callbackData: string | null;
  attachmentName: string | null;
  attachments: IncomingChannelAttachment[];
  metadata: Record<string, unknown>;
}

export interface NormalizedChannelEvent {
  externalEventId: string;
  updateType: string;
  message: IncomingChannelMessage | null;
  ignoreReason: string | null;
}

const telegramUser = z.object({
  id: z.number().int(),
  is_bot: z.boolean().optional(),
  first_name: z.string().optional(),
  last_name: z.string().optional().nullable(),
  username: z.string().optional().nullable(),
}).passthrough();
const telegramFile = z.object({
  file_id: z.string().optional(),
  file_name: z.string().optional(),
  mime_type: z.string().optional(),
  file_size: z.number().int().nonnegative().optional(),
}).passthrough();
const telegramMessage = z.object({
  message_id: z.number().int(),
  from: telegramUser.optional(),
  chat: z.object({ id: z.number().int(), type: z.string().optional() }).passthrough(),
  text: z.string().optional(),
  caption: z.string().optional(),
  photo: z.array(telegramFile).optional(),
  document: telegramFile.optional(),
  video: telegramFile.optional(),
  voice: telegramFile.optional(),
  audio: telegramFile.optional(),
  date: z.number().int().optional(),
}).passthrough();
const telegramUpdate = z.object({
  update_id: z.number().int(),
  message: telegramMessage.optional(),
  callback_query: z.object({
    id: z.string(),
    from: telegramUser,
    message: telegramMessage.optional(),
    data: z.string().optional(),
  }).passthrough().optional(),
}).passthrough();

const maxUser = z.object({
  user_id: z.number().int(),
  first_name: z.string().optional(),
  last_name: z.string().optional().nullable(),
  username: z.string().optional().nullable(),
  is_bot: z.boolean().optional(),
}).passthrough();
const maxMessageBody = z.object({
  mid: z.string().min(1),
  text: z.string().optional().nullable(),
  attachments: z.array(z.object({ type: z.string(), payload: z.record(z.string(), z.unknown()).optional() }).passthrough()).optional().nullable(),
}).passthrough();
const maxMessage = z.object({
  sender: maxUser.optional(),
  recipient: z.object({
    chat_id: z.number().int().optional().nullable(),
    chat_type: z.string().optional(),
    user_id: z.number().int().optional().nullable(),
  }).passthrough(),
  message: maxMessageBody.optional().nullable(),
  body: maxMessageBody.optional().nullable(),
}).passthrough();
const maxUpdate = z.object({
  update_type: z.string().min(1),
  timestamp: z.number().int().optional(),
  message: maxMessage.optional(),
  callback: z.object({
    callback_id: z.string().min(1),
    payload: z.string().optional(),
    timestamp: z.number().int().optional(),
    user: maxUser,
  }).passthrough().optional(),
}).passthrough();

function personName(first?: string, last?: string | null, username?: string | null, fallback?: string) {
  return [first, last].filter(Boolean).join(" ").trim() || (username ? `@${username}` : fallback || "Клиент");
}

function invalid(provider: ChannelProvider): never {
  throw new ApplicationError("VALIDATION_ERROR", `Некорректный payload ${provider}`);
}

function interactionKind(text: string | undefined): "text" | "command" {
  return text?.trim().startsWith("/") ? "command" : "text";
}

function stringValue(value: unknown) {
  return typeof value === "string" && value ? value : null;
}

function numberValue(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

export function normalizeChannelEvent(provider: ChannelProvider, payload: unknown): NormalizedChannelEvent {
  if (provider === "Telegram") {
    const parsed = telegramUpdate.safeParse(payload);
    if (!parsed.success) invalid(provider);
    const update = parsed.data;
    if (update.callback_query) {
      const callback = update.callback_query;
      const sender = callback.from;
      const chatId = callback.message?.chat.id ?? sender.id;
      const externalUserId = String(sender.id);
      return {
        externalEventId: String(update.update_id),
        updateType: "callback_query",
        ignoreReason: null,
        message: {
          externalMessageId: `callback:${callback.id}`,
          externalUserId,
          externalChatId: String(chatId),
          displayName: personName(sender.first_name, sender.last_name, sender.username, `Telegram ${externalUserId}`),
          handle: sender.username ? `@${sender.username}` : `telegram:${externalUserId}`,
          text: "Выбор кнопки",
          kind: "button",
          callbackData: callback.data ?? null,
          attachmentName: null,
          attachments: [],
          metadata: {
            externalMessageId: `callback:${callback.id}`,
            callbackId: callback.id,
            chatType: callback.message?.chat.type ?? null,
          },
        },
      };
    }
    if (!update.message) {
      return { externalEventId: String(update.update_id), updateType: "other", message: null, ignoreReason: "Тип события не поддерживается" };
    }
    const message = update.message;
    const sender = message.from;
    if (sender?.is_bot) {
      return { externalEventId: String(update.update_id), updateType: "message", message: null, ignoreReason: "Сообщение бота пропущено" };
    }
    const externalUserId = String(sender?.id ?? message.chat.id);
    const attachments: IncomingChannelAttachment[] = [];
    const photo = message.photo?.at(-1);
    if (photo) attachments.push({ kind: "photo", fileName: "Фотография Telegram", providerFileId: photo.file_id, mimeType: "image/jpeg", size: photo.file_size });
    for (const [kind, file] of [["document", message.document], ["video", message.video], ["voice", message.voice], ["audio", message.audio]] as const) {
      if (!file) continue;
      attachments.push({
        kind: kind === "audio" ? "voice" : kind,
        fileName: file.file_name ?? (kind === "voice" ? "Голосовое сообщение Telegram" : kind === "audio" ? "Аудио Telegram" : kind === "video" ? "Видео Telegram" : "Документ Telegram"),
        providerFileId: file.file_id,
        mimeType: file.mime_type,
        size: file.file_size,
      });
    }
    const attachmentName = attachments[0]?.fileName ?? null;
    const text = message.text?.trim() || message.caption?.trim() || (attachmentName ? `[${attachmentName}]` : "[Сообщение без текста]");
    return {
      externalEventId: String(update.update_id),
      updateType: "message",
      ignoreReason: null,
      message: {
        externalMessageId: String(message.message_id),
        externalUserId,
        externalChatId: String(message.chat.id),
        displayName: personName(sender?.first_name, sender?.last_name, sender?.username, `Telegram ${externalUserId}`),
        handle: sender?.username ? `@${sender.username}` : `telegram:${externalUserId}`,
        text: text.slice(0, 20_000),
        kind: interactionKind(message.text),
        callbackData: null,
        attachmentName,
        attachments,
        metadata: {
          externalMessageId: String(message.message_id),
          chatType: message.chat.type ?? null,
          messageDate: message.date ?? null,
          attachmentTypes: attachments.map((item) => item.kind),
        },
      },
    };
  }

  const parsed = maxUpdate.safeParse(payload);
  if (!parsed.success) invalid(provider);
  const update = parsed.data;
  if (update.update_type === "message_callback" && update.callback) {
    const callback = update.callback;
    const sender = callback.user;
    if (sender.is_bot) return { externalEventId: callback.callback_id, updateType: update.update_type, message: null, ignoreReason: "Сообщение бота пропущено" };
    const externalUserId = String(sender.user_id);
    const recipient = update.message?.recipient;
    const externalChatId = recipient?.chat_id !== null && recipient?.chat_id !== undefined
      ? String(recipient.chat_id)
      : `user:${externalUserId}`;
    return {
      externalEventId: callback.callback_id,
      updateType: update.update_type,
      ignoreReason: null,
      message: {
        externalMessageId: `callback:${callback.callback_id}`,
        externalUserId,
        externalChatId,
        displayName: personName(sender.first_name, sender.last_name, sender.username, `MAX ${externalUserId}`),
        handle: sender.username ? `@${sender.username}` : `max:${externalUserId}`,
        text: "Выбор кнопки",
        kind: "button",
        callbackData: callback.payload ?? null,
        attachmentName: null,
        attachments: [],
        metadata: {
          externalMessageId: `callback:${callback.callback_id}`,
          callbackId: callback.callback_id,
          chatType: recipient?.chat_type ?? null,
          updateTimestamp: callback.timestamp ?? update.timestamp ?? null,
        },
      },
    };
  }
  if (update.update_type !== "message_created" || !update.message) {
    return {
      externalEventId: `${update.update_type}:${update.timestamp ?? "unknown"}`,
      updateType: update.update_type,
      message: null,
      ignoreReason: "Тип события не поддерживается",
    };
  }
  const body = update.message.message ?? update.message.body;
  if (!body) invalid(provider);
  const sender = update.message.sender;
  if (sender?.is_bot) {
    return { externalEventId: body.mid, updateType: update.update_type, message: null, ignoreReason: "Сообщение бота пропущено" };
  }
  const externalUserId = String(sender?.user_id ?? update.message.recipient.user_id ?? "");
  if (!externalUserId) invalid(provider);
  const externalChatId = update.message.recipient.chat_id !== null && update.message.recipient.chat_id !== undefined
    ? String(update.message.recipient.chat_id)
    : `user:${externalUserId}`;
  const rawAttachments = body.attachments ?? [];
  const attachments = rawAttachments.filter((item) => ["image", "photo", "file", "video", "audio"].includes(item.type)).map((item): IncomingChannelAttachment => {
    const kind: IncomingChannelAttachment["kind"] = item.type === "image" || item.type === "photo" ? "photo" : item.type === "file" ? "document" : item.type === "video" ? "video" : "voice";
    const fileName = stringValue(item.payload?.file_name) ?? `Вложение MAX · ${item.type}`;
    return {
      kind,
      fileName,
      providerFileId: stringValue(item.payload?.token) ?? undefined,
      sourceUrl: stringValue(item.payload?.url) ?? undefined,
      mimeType: stringValue(item.payload?.mime_type) ?? undefined,
      size: numberValue(item.payload?.size) ?? undefined,
    };
  });
  const attachmentName = attachments[0]?.fileName ?? (rawAttachments.length ? `Вложение MAX · ${rawAttachments[0].type}` : null);
  return {
    externalEventId: body.mid,
    updateType: update.update_type,
    ignoreReason: null,
    message: {
      externalMessageId: body.mid,
      externalUserId,
      externalChatId,
      displayName: personName(sender?.first_name, sender?.last_name, sender?.username, `MAX ${externalUserId}`),
      handle: sender?.username ? `@${sender.username}` : `max:${externalUserId}`,
      text: (body.text?.trim() || (attachmentName ? `[${attachmentName}]` : "[Сообщение без текста]")).slice(0, 20_000),
      kind: interactionKind(body.text ?? undefined),
      callbackData: null,
      attachmentName,
      attachments,
      metadata: {
        externalMessageId: body.mid,
        chatType: update.message.recipient.chat_type ?? null,
        updateTimestamp: update.timestamp ?? null,
        attachmentTypes: rawAttachments.map((item) => item.type),
      },
    },
  };
}
