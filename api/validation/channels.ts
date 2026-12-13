import { z } from "zod";
import { CHANNEL_PROVIDERS } from "@contracts/channels";
import type { ChannelProvider } from "@contracts/channels";

export function channelProviderTokenIssue(provider: ChannelProvider, token: string) {
  if (provider === "Telegram" && !/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)) {
    return "Токен Telegram должен иметь формат 123456:ABC…";
  }
  return null;
}

export const channelIdSchema = z.object({ id: z.number().int().positive() }).strict();

export const createChannelAccountSchema = z.object({
  provider: z.enum(CHANNEL_PROVIDERS),
  name: z.string().trim().min(2, "Укажите название подключения").max(160),
  token: z.string().trim().min(10, "Укажите токен бота").max(4096),
  publicBaseUrl: z.string().trim().url("Укажите корректный публичный адрес").max(2048),
}).strict().superRefine((input, context) => {
  const issue = channelProviderTokenIssue(input.provider, input.token);
  if (issue) context.addIssue({ code: "custom", path: ["token"], message: issue });
});

export const updateChannelTokenSchema = channelIdSchema.extend({
  token: z.string().trim().min(10, "Укажите новый токен").max(4096),
}).strict();

export const channelLimitSchema = z.object({
  limit: z.number().int().min(1).max(100).default(50),
}).strict();
