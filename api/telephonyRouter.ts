import { TRPCError } from "@trpc/server";
import { ApplicationError } from "./applicationError";
import { createRouter, publicQuery } from "./middleware";
import { originateCallSchema, saveTelephonySettingsSchema } from "./validation/telephony";
import {
  checkTelephonyConnection,
  disableTelephony,
  getTelephonyOverview,
  originateTelephonyCall,
  saveTelephonySettings,
} from "./services/telephonyService";

async function call<T>(operation: () => Promise<T> | T): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof ApplicationError)) throw error;
    const code = error.code === "VALIDATION_ERROR" ? "BAD_REQUEST" : error.code;
    throw new TRPCError({ code, message: error.message });
  }
}

export const telephonyRouter = createRouter({
  overview: publicQuery.query(() => call(getTelephonyOverview)),
  saveSettings: publicQuery.input(saveTelephonySettingsSchema)
    .mutation(({ input }) => call(() => saveTelephonySettings(input))),
  checkConnection: publicQuery.mutation(() => call(checkTelephonyConnection)),
  disable: publicQuery.mutation(() => call(disableTelephony)),
  originate: publicQuery.input(originateCallSchema)
    .mutation(({ input }) => call(() => originateTelephonyCall(input))),
});
