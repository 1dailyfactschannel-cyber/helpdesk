import { z } from 'zod';
import {
  CUSTOM_FIELD_SCOPES,
  CUSTOM_FIELD_TYPES,
} from '@contracts/ticketConfiguration';

const id = z.number().int().positive();
const name = z.string().trim().min(2, 'Укажите название').max(120);
const description = z.string().trim().max(300).optional();

export const createDepartmentSchema = z.object({
  name,
  description,
}).strict();

export const createTeamSchema = z.object({
  departmentId: id,
  name,
  description,
}).strict();

export const createAgentSchema = z.object({
  teamId: id,
  name: z.string().trim().min(2, 'Укажите имя исполнителя').max(160),
  email: z.string().trim().email('Некорректный email').max(320).optional(),
}).strict();

export const entityEnabledSchema = z.object({
  id,
  enabled: z.boolean(),
}).strict();

export const createLabelSchema = z.object({
  name: z.string().trim().min(2, 'Укажите название метки').max(80),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Выберите цвет в формате #RRGGBB'),
}).strict();

export const customFieldValueSchema = z.union([
  z.string().max(10_000),
  z.number().min(-1_000_000_000_000).max(1_000_000_000_000),
  z.boolean(),
  z.array(z.string().max(200)).max(100),
  z.null(),
]);

export const ticketCustomFieldValueSchema = z.object({
  fieldId: id,
  value: customFieldValueSchema,
}).strict();

const fieldDefinitionShape = {
  name,
  description,
  type: z.enum(CUSTOM_FIELD_TYPES),
  scope: z.enum(CUSTOM_FIELD_SCOPES),
  departmentId: id.nullable().optional(),
  required: z.boolean(),
  options: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
};

function validateFieldDefinition(
  value: {
    type: (typeof CUSTOM_FIELD_TYPES)[number];
    scope: (typeof CUSTOM_FIELD_SCOPES)[number];
    departmentId?: number | null;
    options?: string[];
  },
  context: z.RefinementCtx,
) {
  if (value.scope === 'department' && !value.departmentId) {
    context.addIssue({ code: 'custom', message: 'Выберите департамент для поля', path: ['departmentId'] });
  }
  if (value.scope === 'global' && value.departmentId) {
    context.addIssue({ code: 'custom', message: 'Глобальное поле не должно быть привязано к департаменту', path: ['departmentId'] });
  }
  if ((value.type === 'single_select' || value.type === 'multi_select')
    && new Set((value.options ?? []).map((option) => option.trim()).filter(Boolean)).size < 2) {
    context.addIssue({ code: 'custom', message: 'Добавьте минимум два варианта списка', path: ['options'] });
  }
}

export const createCustomFieldSchema = z.object({
  key: z.string().trim().regex(/^[a-z][a-z0-9_]{1,79}$/, 'Ключ: латиница, цифры и _, начиная с буквы'),
  ...fieldDefinitionShape,
}).strict().superRefine(validateFieldDefinition);

export const updateCustomFieldSchema = z.object({
  id,
  expectedVersion: z.number().int().positive(),
  position: z.number().int().min(0).max(100_000),
  ...fieldDefinitionShape,
}).strict().superRefine(validateFieldDefinition);
