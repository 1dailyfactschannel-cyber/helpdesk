import { z } from "zod";
import { FORM_FIELD_LIMITS, FORM_FIELD_TYPES } from "@contracts/forms";
import { PRIORITIES } from "@contracts/helpdesk";

export const formFieldSchema = z.object({
  id: z.string().trim().min(1).max(60).regex(/^[a-z0-9-]+$/, "Идентификатор поля: латиница, цифры и дефис").optional(),
  label: z.string().trim().min(1, "Укажите название поля").max(FORM_FIELD_LIMITS.maxLabelLength),
  type: z.enum(FORM_FIELD_TYPES),
  required: z.boolean(),
  options: z.array(z.string().trim().min(1).max(160)).max(FORM_FIELD_LIMITS.maxOptions),
  placeholder: z.string().trim().max(160).optional(),
});

export const formUpsertSchema = z.object({
  name: z.string().trim().min(2, "Название формы слишком короткое").max(160),
  description: z.string().trim().max(500),
  fields: z.array(formFieldSchema).min(1, "Добавьте хотя бы одно поле").max(FORM_FIELD_LIMITS.maxFields),
  priority: z.enum(PRIORITIES),
});

export const formUpdateSchema = z.object({
  id: z.number().int().positive(),
  expectedVersion: z.number().int().positive(),
  patch: formUpsertSchema.partial(),
});

export const formEnabledSchema = z.object({
  id: z.number().int().positive(),
  expectedVersion: z.number().int().positive(),
  enabled: z.boolean(),
});

/** Публичная отправка: значения по id полей + honeypot против ботов. */
export const formSubmissionSchema = z.object({
  values: z.record(z.string().trim().min(1).max(60), z.string().max(FORM_FIELD_LIMITS.maxValueLength)),
  company: z.string().max(200).optional(), // honeypot: у человека пустое
});

export const formAttachSchema = z.object({
  ticketId: z.number().int().positive(),
  attachmentIds: z.array(z.number().int().positive()).min(1).max(FORM_FIELD_LIMITS.maxFiles),
});
