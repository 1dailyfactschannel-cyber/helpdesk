import { z } from "zod";
import { CHANNELS, PRIORITIES, TICKET_STATUSES } from "@contracts/helpdesk";
import { FOLDER_LIMITS } from "@contracts/folders";

const maxItems = FOLDER_LIMITS.maxItemsPerCriterion;

export const folderCriteriaSchema = z.object({
  clientIds: z.array(z.number().int().positive()).max(maxItems).default([]),
  channels: z.array(z.enum(CHANNELS)).max(maxItems).default([]),
  statuses: z.array(z.enum(TICKET_STATUSES)).max(maxItems).default([]),
  priorities: z.array(z.enum(PRIORITIES)).max(maxItems).default([]),
  assignees: z.array(z.string().trim().min(1).max(160)).max(maxItems).default([]),
  tags: z.array(z.string().trim().min(1).max(40)).max(maxItems).default([]),
  unreadOnly: z.boolean().default(false),
  slaRiskOnly: z.boolean().default(false),
}).strict();

const folderNameSchema = z.string().trim().min(2, "Укажите название папки").max(FOLDER_LIMITS.maxNameLength);

export const folderCreateSchema = z.object({
  name: folderNameSchema,
  criteria: folderCriteriaSchema,
}).strict();

export const folderUpdateSchema = z.object({
  id: z.number().int().positive(),
  expectedVersion: z.number().int().positive(),
  name: folderNameSchema.optional(),
  criteria: folderCriteriaSchema.optional(),
}).strict().refine((value) => value.name !== undefined || value.criteria !== undefined, {
  message: "Передайте хотя бы одно изменение",
});

export const folderIdSchema = z.object({ id: z.number().int().positive() }).strict();
