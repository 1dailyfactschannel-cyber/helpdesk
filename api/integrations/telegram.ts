import { providerBinary, providerJson, splitProviderText } from "./providerHttp";
import { safeFileName } from "./media";
import { ProviderRequestError } from "./types";
import type { ChannelProviderAdapter, ChannelSendResult, SendChannelAttachmentInput, SendChannelMessageInput } from "./types";
import type { IncomingChannelAttachment } from "@contracts/integrations";

const API_ROOT = "https://api.telegram.org";
const lastChatSend = new Map<string, number>();

async function paceChat(chatId: string) {
  const previous = lastChatSend.get(chatId) ?? 0;
  const wait = Math.max(0, 1_020 - (Date.now() - previous));
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  lastChatSend.set(chatId, Date.now());
}

export function createTelegramAdapter(fetchImpl?: typeof fetch): ChannelProviderAdapter {
  async function call(token: string, method: string, body?: unknown) {
    const result = await providerJson({
      url: `${API_ROOT}/bot${token}/${method}`,
      method: body === undefined ? "GET" : "POST",
      body,
      provider: "Telegram",
      fetchImpl,
    });
    if (result.body.ok === false) {
      throw new ProviderRequestError(
        typeof result.body.description === "string" ? result.body.description : "Telegram отклонил запрос",
        400,
      );
    }
    return result;
  }

  return {
    provider: "Telegram",
    async getProfile(token) {
      const { body } = await call(token, "getMe");
      const profile = body.result as Record<string, unknown>;
      return {
        id: String(profile.id),
        name: [profile.first_name, profile.last_name].filter(Boolean).join(" ") || "Telegram Bot",
        username: typeof profile.username === "string" ? profile.username : null,
      };
    },
    async registerWebhook(token, callbackUrl, secret) {
      await call(token, "setWebhook", {
        url: callbackUrl,
        secret_token: secret,
        allowed_updates: ["message", "callback_query"],
        drop_pending_updates: false,
        max_connections: 40,
      });
    },
    async unregisterWebhook(token) {
      await call(token, "deleteWebhook", { drop_pending_updates: false });
    },
    async getSubscription(token) {
      const { body } = await call(token, "getWebhookInfo");
      const info = body.result as Record<string, unknown>;
      const url = typeof info.url === "string" ? info.url : "";
      return { registered: Boolean(url), url: url || null };
    },
    async sendMessage(token, input: SendChannelMessageInput) {
      const ids: string[] = [];
      let responseStatus = 200;
      const chunks = splitProviderText(input.text, 4096);
      for (const [index, text] of chunks.entries()) {
        await paceChat(input.chatId);
        const buttons = index === chunks.length - 1 ? input.buttons ?? [] : [];
        const { status, body } = await call(token, "sendMessage", {
          chat_id: input.chatId,
          text,
          disable_web_page_preview: true,
          reply_markup: buttons.length
            ? { inline_keyboard: buttons.map((button) => [{ text: button.label, callback_data: button.id }]) }
            : undefined,
        });
        responseStatus = status;
        const message = body.result as Record<string, unknown>;
        if (message.message_id !== undefined) ids.push(String(message.message_id));
      }
      return { providerMessageId: ids.join(",") || null, responseStatus };
    },
    async downloadAttachment(token: string, input: IncomingChannelAttachment) {
      if (!input.providerFileId) throw new ProviderRequestError("Telegram не передал file_id", 400);
      const { body } = await call(token, "getFile", { file_id: input.providerFileId });
      const result = body.result as Record<string, unknown> | undefined;
      const filePath = typeof result?.file_path === "string" ? result.file_path : "";
      if (!filePath || filePath.startsWith("/") || filePath.includes("..")) {
        throw new ProviderRequestError("Telegram не вернул корректный путь файла", 502);
      }
      const file = await providerBinary({
        url: `${API_ROOT}/file/bot${token}/${filePath}`,
        provider: "Telegram",
        fetchImpl,
      });
      return {
        bytes: file.bytes,
        fileName: safeFileName(input.fileName ?? file.fileName ?? filePath.split("/").pop(), "telegram-file"),
        mimeType: input.mimeType ?? file.mimeType,
        size: file.bytes.byteLength,
      };
    },
    async sendAttachment(token: string, input: SendChannelAttachmentInput): Promise<ChannelSendResult> {
      const method = input.attachment.kind === "photo" ? "sendPhoto"
        : input.attachment.kind === "video" ? "sendVideo"
          : input.attachment.kind === "voice" ? "sendAudio" : "sendDocument";
      const field = method.slice(4).toLowerCase();
      const form = new FormData();
      form.set("chat_id", input.chatId);
      if (input.caption) form.set("caption", input.caption.slice(0, 1024));
      form.set(field, new Blob([input.bytes.slice().buffer as ArrayBuffer], { type: input.attachment.mimeType }), safeFileName(input.attachment.name));
      await paceChat(input.chatId);
      const { status, body } = await call(token, method, form);
      const message = body.result as Record<string, unknown>;
      return { providerMessageId: message.message_id === undefined ? null : String(message.message_id), responseStatus: status };
    },
  };
}
