import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { WEBHOOK_EVENTS } from "@contracts/integrations";
import { ApplicationError } from "./applicationError";
import { createRouter, publicQuery } from "./middleware";
import {
  createWebhookSubscription,
  getWebhookDeliveryDetails,
  getWebhookStatus,
  listWebhookDeliveries,
  listWebhookSubscriptions,
  retryWebhookDelivery,
  rotateWebhookSubscriptionSecret,
  setWebhookSubscriptionEnabled,
} from "./services/webhookService";

async function call<T>(operation: () => Promise<T> | T): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof ApplicationError)) throw error;
    const code = error.code === "VALIDATION_ERROR" ? "BAD_REQUEST" : error.code;
    throw new TRPCError({ code, message: error.message });
  }
}

const idSchema = z.object({ id: z.number().int().positive() }).strict();
const eventsSchema = z.array(z.enum(WEBHOOK_EVENTS)).min(1, "Выберите хотя бы одно событие").max(3)
  .refine((events) => new Set(events).size === events.length, "События не должны повторяться");

export const webhookRouter = createRouter({
  status: publicQuery.query(() => call(getWebhookStatus)),
  listSubscriptions: publicQuery.query(() => call(listWebhookSubscriptions)),
  createSubscription: publicQuery.input(z.object({
    name: z.string().trim().min(2, "Укажите название подписки").max(160),
    url: z.string().trim().min(8).max(2048),
    events: eventsSchema,
  }).strict()).mutation(({ input }) => call(() => createWebhookSubscription(input))),
  setSubscriptionEnabled: publicQuery.input(idSchema.extend({ enabled: z.boolean() }).strict())
    .mutation(({ input }) => call(() => setWebhookSubscriptionEnabled(input.id, input.enabled))),
  rotateSubscriptionSecret: publicQuery.input(idSchema)
    .mutation(({ input }) => call(() => rotateWebhookSubscriptionSecret(input.id))),
  listDeliveries: publicQuery.input(z.object({
    limit: z.number().int().min(1).max(100).default(50),
  }).strict()).query(({ input }) => call(() => listWebhookDeliveries(input.limit))),
  deliveryDetails: publicQuery.input(idSchema)
    .query(({ input }) => call(() => getWebhookDeliveryDetails(input.id))),
  retryDelivery: publicQuery.input(idSchema)
    .mutation(({ input }) => call(() => retryWebhookDelivery(input.id))),
});
