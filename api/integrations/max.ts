import { providerBinary, providerJson, splitProviderText } from "./providerHttp";
import { isPublicHttpsCallback } from "../channelCrypto";
import { safeFileName } from "./media";
import { ProviderRequestError } from "./types";
import type { ChannelProviderAdapter, SendChannelAttachmentInput, SendChannelMessageInput } from "./types";
import type { IncomingChannelAttachment } from "@contracts/integrations";

const API_ROOT = "https://platform-api2.max.ru";
const lastChatSend = new Map<string, number>();

async function paceChat(chatId: string) {
  const previous = lastChatSend.get(chatId) ?? 0;
  const wait = Math.max(0, 520 - (Date.now() - previous));
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  lastChatSend.set(chatId, Date.now());
}

export function createMaxAdapter(fetchImpl?: typeof fetch): ChannelProviderAdapter {
  async function call(token: string, path: string, method: "GET" | "POST" | "DELETE" = "GET", body?: unknown) {
    const result = await providerJson({
      url: `${API_ROOT}${path}`,
      method,
      body,
      provider: "MAX",
      headers: { Authorization: token },
      fetchImpl,
    });
    if (result.body.success === false) {
      throw new ProviderRequestError(
        typeof result.body.message === "string" ? result.body.message : "MAX отклонил запрос",
        400,
      );
    }
    return result;
  }

  return {
    provider: "MAX",
    async getProfile(token) {
      const { body } = await call(token, "/me");
      return {
        id: String(body.user_id),
        name: [body.first_name, body.last_name].filter(Boolean).join(" ") || "MAX Bot",
        username: typeof body.username === "string" ? body.username : null,
      };
    },
    async registerWebhook(token, callbackUrl, secret) {
      await call(token, "/subscriptions", "POST", {
        url: callbackUrl,
        update_types: ["message_created", "message_callback"],
        secret,
      });
    },
    async unregisterWebhook(token, callbackUrl) {
      await call(token, `/subscriptions?url=${encodeURIComponent(callbackUrl)}`, "DELETE");
    },
    async getSubscription(token, callbackUrl) {
      const { body } = await call(token, "/subscriptions");
      const subscriptions = Array.isArray(body.subscriptions) ? body.subscriptions : [];
      const records = subscriptions.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"));
      const matching = callbackUrl
        ? records.find((item) => item.url === callbackUrl)
        : records[0];
      const url = typeof matching?.url === "string" ? matching.url : null;
      return { registered: Boolean(url), url };
    },
    async sendMessage(token, input: SendChannelMessageInput) {
      const ids: string[] = [];
      let responseStatus = 200;
      const target = input.chatId.startsWith("user:")
        ? `user_id=${encodeURIComponent(input.chatId.slice(5))}`
        : `chat_id=${encodeURIComponent(input.chatId)}`;
      const chunks = splitProviderText(input.text, 4000);
      for (const [index, text] of chunks.entries()) {
        await paceChat(input.chatId);
        const buttons = index === chunks.length - 1 ? input.buttons ?? [] : [];
        const { status, body } = await call(token, `/messages?${target}`, "POST", {
          text,
          attachments: buttons.length
            ? [{ type: "inline_keyboard", payload: { buttons: buttons.map((button) => [{ type: "callback", text: button.label, payload: button.id }]) } }]
            : undefined,
        });
        responseStatus = status;
        const outer = body.message as Record<string, unknown> | undefined;
        const messageBody = (outer?.body ?? outer?.message) as Record<string, unknown> | undefined;
        if (typeof messageBody?.mid === "string") ids.push(messageBody.mid);
      }
      return { providerMessageId: ids.join(",") || null, responseStatus };
    },
    async downloadAttachment(_token: string, input: IncomingChannelAttachment) {
      if (!input.sourceUrl || !(await isPublicHttpsCallback(input.sourceUrl))) {
        throw new ProviderRequestError("MAX не передал безопасный URL вложения", 400);
      }
      const file = await providerBinary({ url: input.sourceUrl, provider: "MAX", fetchImpl });
      return {
        bytes: file.bytes,
        fileName: safeFileName(input.fileName ?? file.fileName, "max-file"),
        mimeType: input.mimeType ?? file.mimeType,
        size: file.bytes.byteLength,
      };
    },
    async sendAttachment(token: string, input: SendChannelAttachmentInput) {
      const uploadType = input.attachment.kind === "photo" ? "image"
        : input.attachment.kind === "video" ? "video"
          : input.attachment.kind === "voice" ? "audio" : "file";
      const upload = await call(token, `/uploads?type=${uploadType}`, "POST", {});
      const uploadUrl = typeof upload.body.url === "string" ? upload.body.url : "";
      if (!uploadUrl || !(await isPublicHttpsCallback(uploadUrl))) {
        throw new ProviderRequestError("MAX не вернул безопасный URL загрузки", 502);
      }
      const form = new FormData();
      form.set("data", new Blob([input.bytes.slice().buffer as ArrayBuffer], { type: input.attachment.mimeType }), safeFileName(input.attachment.name));
      const uploaded = await providerJson({ url: uploadUrl, method: "POST", body: form, provider: "MAX", fetchImpl, timeoutMs: 30_000 });
      let uploadToken = typeof upload.body.token === "string" ? upload.body.token
        : typeof uploaded.body.token === "string" ? uploaded.body.token : null;
      if (!uploadToken && uploaded.body.photos && typeof uploaded.body.photos === "object") {
        const photo = Object.values(uploaded.body.photos as Record<string, unknown>)[0] as Record<string, unknown> | undefined;
        uploadToken = typeof photo?.token === "string" ? photo.token : null;
      }
      if (!uploadToken) throw new ProviderRequestError("MAX не вернул token загруженного файла", 502);
      const target = input.chatId.startsWith("user:")
        ? `user_id=${encodeURIComponent(input.chatId.slice(5))}`
        : `chat_id=${encodeURIComponent(input.chatId)}`;
      await paceChat(input.chatId);
      const { status, body } = await call(token, `/messages?${target}`, "POST", {
        text: input.caption?.slice(0, 4000),
        attachments: [{ type: uploadType, payload: { token: uploadToken } }],
      });
      const outer = body.message as Record<string, unknown> | undefined;
      const messageBody = (outer?.body ?? outer?.message) as Record<string, unknown> | undefined;
      return { providerMessageId: typeof messageBody?.mid === "string" ? messageBody.mid : null, responseStatus: status };
    },
  };
}
