import { z } from "zod";
import { createRouter, publicQuery } from "./middleware";
import {
  advanceEmulator,
  getBotDetail,
  getBotWorkspace,
  publishBot,
  rollbackBot,
  saveBotDraft,
  startEmulator,
  validateDraftGraph,
} from "./services/botService";
import {
  botIdSchema,
  botGraphSchema,
  emulatorInputSchema,
  publishBotSchema,
  rollbackBotSchema,
  saveBotSchema,
} from "./validation/bots";

export const botRouter = createRouter({
  workspace: publicQuery.query(() => getBotWorkspace()),
  detail: publicQuery.input(botIdSchema).query(({ input }) => getBotDetail(input.botId)),
  validate: publicQuery.input(z.object({ graph: botGraphSchema })).query(({ input }) => validateDraftGraph(input.graph)),
  save: publicQuery.input(saveBotSchema).mutation(({ input }) => saveBotDraft(input)),
  publish: publicQuery.input(publishBotSchema).mutation(({ input }) => publishBot(input.botId, input.expectedRevision)),
  rollback: publicQuery.input(rollbackBotSchema).mutation(({ input }) => rollbackBot(input.botId, input.expectedRevision, input.version)),
  emulatorStart: publicQuery.input(botIdSchema).mutation(({ input }) => startEmulator(input.botId)),
  emulatorInput: publicQuery.input(emulatorInputSchema).mutation(({ input }) => advanceEmulator(input)),
});
