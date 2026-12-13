import { z } from 'zod';
import { normalizeClientDomainMask } from '../domain/clientAutomation';

export const createClientGroupSchema = z.object({
  name: z.string().trim().min(2, 'Укажите название группы').max(120),
  description: z.string().trim().max(300).optional(),
}).strict();

export const createClientAutomationSchema = z.object({
  name: z.string().trim().min(2, 'Укажите название автоматизации').max(160),
  domainMask: z.string().trim().min(3).max(260)
    .refine((value) => normalizeClientDomainMask(value) !== null, 'Используйте example.com, *.example.com или *@example.com'),
  groupId: z.number().int().positive(),
}).strict();

export const assignClientGroupSchema = z.object({
  contactId: z.number().int().positive(),
  groupId: z.number().int().positive().nullable(),
}).strict();

export const setClientAutomationEnabledSchema = z.object({
  id: z.number().int().positive(),
  enabled: z.boolean(),
}).strict();

export const clientAutomationIdSchema = z.object({
  id: z.number().int().positive(),
}).strict();
