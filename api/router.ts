import { z } from "zod";
import { createRouter, publicQuery } from "./middleware";
import { apiTokenRouter } from "./apiTokenRouter";
import { emailRouter } from "./emailRouter";
import { webhookRouter } from "./webhookRouter";
import { channelRouter } from "./channelRouter";
import { botRouter } from "./botRouter";
import { attachmentRouter } from "./attachmentRouter";
import { telephonyRouter } from "./telephonyRouter";
import { clientsRouter } from "./clientsRouter";
import { ticketConfigurationRouter } from "./ticketConfigurationRouter";
import { reportRouter } from "./reportRouter";
import { formRouter } from "./formRouter";
import { folderRouter } from "./folderRouter";
import {
  addTicketMessage,
  createTicket,
  getWorkspaceTicket,
  listTicketActivity,
  listWorkspaceTickets,
  updateTicket,
} from "./services/ticketService";
import { createMessageSchema, createTicketSchema, ticketPatchSchema } from "./validation/tickets";

export const appRouter = createRouter({
  ping: publicQuery.query(() => ({ ok: true, ts: Date.now() })),
  apiTokens: apiTokenRouter,
  email: emailRouter,
  webhooks: webhookRouter,
  channels: channelRouter,
  bots: botRouter,
  attachments: attachmentRouter,
  telephony: telephonyRouter,
  clients: clientsRouter,
  ticketConfiguration: ticketConfigurationRouter,
  reports: reportRouter,
  forms: formRouter,
  folders: folderRouter,
  tickets: createRouter({
    list: publicQuery.query(() => listWorkspaceTickets()),
    byId: publicQuery
      .input(z.object({ id: z.number().int().positive() }))
      .query(({ input }) => getWorkspaceTicket(input.id)),
    activity: publicQuery
      .input(z.object({ id: z.number().int().positive() }))
      .query(({ input }) => listTicketActivity(input.id)),
    create: publicQuery
      .input(createTicketSchema)
      .mutation(({ input }) => createTicket(input, "operator")),
    update: publicQuery
      .input(z.object({
        id: z.number().int().positive(),
        expectedVersion: z.number().int().positive(),
        patch: ticketPatchSchema,
      }))
      .mutation(({ input }) => updateTicket(input.id, input.expectedVersion, input.patch)),
    addMessage: publicQuery
      .input(z.object({
        id: z.number().int().positive(),
        expectedVersion: z.number().int().positive(),
        message: createMessageSchema,
      }))
      .mutation(({ input }) => addTicketMessage(input.id, input.expectedVersion, input.message)),
  }),
});

export type AppRouter = typeof appRouter;
