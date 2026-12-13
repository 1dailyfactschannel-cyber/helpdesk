import { z } from "zod";
import { CHANNELS, MESSAGE_KINDS, PRIORITIES, TICKET_STATUSES, WORK_MODES } from "@contracts/helpdesk";
import { ticketCustomFieldValueSchema } from "./ticketConfiguration";

const nullableId = z.number().int().positive().nullable();

export const createTicketSchema = z.object({
  customer: z.string().trim().min(2, "Укажите клиента").max(160),
  subject: z.string().trim().min(3, "Добавьте тему обращения").max(240),
  text: z.string().trim().min(1, "Добавьте описание").max(20_000),
  channel: z.enum(CHANNELS),
  priority: z.enum(PRIORITIES),
  email: z.string().trim().email().max(320).optional(),
  phone: z.string().trim().min(3).max(64).optional(),
  handle: z.string().trim().min(1).max(160).optional(),
}).strict();

export const ticketPatchShape = {
  status: z.enum(TICKET_STATUSES).optional(),
  assignee: z.string().trim().min(1).max(160).optional(),
  group: z.string().trim().min(1).max(160).optional(),
  priority: z.enum(PRIORITIES).optional(),
  unread: z.number().int().min(0).max(999).optional(),
  workMode: z.enum(WORK_MODES).optional(),
  departmentId: nullableId.optional(),
  teamId: nullableId.optional(),
  agentId: nullableId.optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
  labelIds: z.array(z.number().int().positive()).max(20).optional()
    .refine((ids) => !ids || new Set(ids).size === ids.length, 'Метки не должны повторяться'),
  customFields: z.array(ticketCustomFieldValueSchema).max(100).optional()
    .refine((items) => !items || new Set(items.map((item) => item.fieldId)).size === items.length, 'Поля не должны повторяться'),
};

export const ticketPatchSchema = z.object(ticketPatchShape).strict()
  .refine((patch) => Object.keys(patch).length > 0, "Передайте хотя бы одно изменение");

export const createMessageSchema = z.object({
  kind: z.enum([MESSAGE_KINDS[1], MESSAGE_KINDS[3], MESSAGE_KINDS[4]]),
  text: z.string().trim().min(1).max(20_000),
  attachmentName: z.string().trim().min(1).max(255).optional(),
  attachmentIds: z.array(z.number().int().positive()).max(1).optional(),
}).strict();
