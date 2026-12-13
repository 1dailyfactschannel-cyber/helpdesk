import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { ApplicationError } from "./applicationError";
import { createRouter, publicQuery } from "./middleware";
import {
  channelIdSchema,
  channelLimitSchema,
  createChannelAccountSchema,
  updateChannelTokenSchema,
} from "./validation/channels";
import {
  checkChannelAccount,
  createChannelAccount,
  getChannelOverview,
  listChannelAccounts,
  listChannelDeliveries,
  listChannelEvents,
  retryChannelDelivery,
  setChannelAccountEnabled,
  updateChannelToken,
} from "./services/channelService";

async function call<T>(operation: () => Promise<T> | T): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof ApplicationError)) throw error;
    const code = error.code === "VALIDATION_ERROR" ? "BAD_REQUEST" : error.code;
    throw new TRPCError({ code, message: error.message });
  }
}

export const channelRouter = createRouter({
  overview: publicQuery.query(() => call(getChannelOverview)),
  listAccounts: publicQuery.query(() => call(listChannelAccounts)),
  listEvents: publicQuery.input(channelLimitSchema).query(({ input }) => call(() => listChannelEvents(input.limit))),
  listDeliveries: publicQuery.input(channelLimitSchema).query(({ input }) => call(() => listChannelDeliveries(input.limit))),
  createAccount: publicQuery.input(createChannelAccountSchema)
    .mutation(({ input }) => call(() => createChannelAccount(input))),
  checkAccount: publicQuery.input(channelIdSchema)
    .mutation(({ input }) => call(() => checkChannelAccount(input.id))),
  setAccountEnabled: publicQuery.input(channelIdSchema.extend({ enabled: z.boolean() }).strict())
    .mutation(({ input }) => call(() => setChannelAccountEnabled(input.id, input.enabled))),
  updateToken: publicQuery.input(updateChannelTokenSchema)
    .mutation(({ input }) => call(() => updateChannelToken(input.id, input.token))),
  retryDelivery: publicQuery.input(channelIdSchema)
    .mutation(({ input }) => call(() => retryChannelDelivery(input.id))),
});
