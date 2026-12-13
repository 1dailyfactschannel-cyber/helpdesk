import { z } from "zod";
import { BOT_NODE_TYPES } from "@contracts/bots";
import { PRIORITIES } from "@contracts/helpdesk";

const id = z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, "Только латинские буквы, цифры, _ и -");
const base = {
  id,
  title: z.string().trim().min(1).max(120),
  x: z.number().min(0).max(10_000),
  y: z.number().min(0).max(10_000),
};
const text = z.string().trim().min(1).max(20_000);
const variable = z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_]{0,31}$/);

export const botNodeSchema = z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("trigger"), command: z.string().trim().regex(/^\/[a-z0-9_]{1,31}$/) }),
  z.object({ ...base, type: z.literal("message"), text }),
  z.object({ ...base, type: z.literal("question"), text, variable }),
  z.object({
    ...base,
    type: z.literal("condition"),
    variable,
    operator: z.enum(["equals", "contains", "exists"]),
    value: z.string().max(500),
  }),
  z.object({ ...base, type: z.literal("ticket"), priority: z.enum(PRIORITIES), note: text }),
  z.object({ ...base, type: z.literal("handoff"), text }),
]);

export const botGraphSchema = z.object({
  nodes: z.array(botNodeSchema).min(2).max(60),
  edges: z.array(z.object({
    id,
    from: id,
    to: id,
    label: z.string().trim().min(1).max(64).optional(),
    branch: z.enum(["true", "false"]).optional(),
  })).max(140),
});

export const saveBotSchema = z.object({
  botId: z.number().int().positive(),
  expectedRevision: z.number().int().positive(),
  name: z.string().trim().min(2).max(160),
  graph: botGraphSchema,
});

export const publishBotSchema = z.object({
  botId: z.number().int().positive(),
  expectedRevision: z.number().int().positive(),
});

export const rollbackBotSchema = publishBotSchema.extend({
  version: z.number().int().positive(),
});

export const botIdSchema = z.object({ botId: z.number().int().positive() });

export const emulatorInputSchema = z.object({
  sessionId: z.string().uuid(),
  expectedRevision: z.number().int().positive(),
  input: z.discriminatedUnion("type", [
    z.object({ type: z.literal("text"), text: z.string().trim().min(1).max(4000) }),
    z.object({ type: z.literal("command"), text: z.string().trim().min(2).max(64).regex(/^\//) }),
    z.object({ type: z.literal("button"), edgeId: id, label: z.string().trim().min(1).max(64) }),
  ]),
});

export const botNodeTypesSchema = z.enum(BOT_NODE_TYPES);
