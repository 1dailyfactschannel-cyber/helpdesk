import type {
  CustomFieldDefinition,
  CustomFieldValue,
  TicketCustomFieldValue,
} from '@contracts/ticketConfiguration';

export interface OrganizationIds {
  departmentId: number | null;
  teamId: number | null;
  agentId: number | null;
}

export interface OrganizationPatch {
  departmentId?: number | null;
  teamId?: number | null;
  agentId?: number | null;
}

export interface OrganizationDirectory {
  departments: Array<{ id: number; name: string }>;
  teams: Array<{ id: number; departmentId: number; name: string }>;
  agents: Array<{ id: number; teamId: number; name: string }>;
}

export function resolveOrganizationSelection(
  current: OrganizationIds,
  patch: OrganizationPatch,
  directory: OrganizationDirectory,
): OrganizationIds {
  const departmentId = patch.departmentId !== undefined ? patch.departmentId : current.departmentId;
  let teamId = patch.teamId !== undefined ? patch.teamId : current.teamId;
  let agentId = patch.agentId !== undefined ? patch.agentId : current.agentId;

  if (patch.departmentId !== undefined && patch.departmentId !== current.departmentId) {
    const currentTeam = current.teamId === null
      ? undefined
      : directory.teams.find((team) => team.id === current.teamId);
    if (patch.teamId === undefined && currentTeam?.departmentId !== departmentId) teamId = null;
  }

  if ((patch.departmentId !== undefined && patch.departmentId !== current.departmentId)
    || (patch.teamId !== undefined && patch.teamId !== current.teamId)) {
    const currentAgent = current.agentId === null
      ? undefined
      : directory.agents.find((agent) => agent.id === current.agentId);
    if (patch.agentId === undefined && currentAgent?.teamId !== teamId) agentId = null;
  }

  return { departmentId, teamId, agentId };
}

export function validateOrganizationSelection(
  selection: OrganizationIds,
  directory: OrganizationDirectory,
): string | null {
  if (selection.departmentId !== null
    && !directory.departments.some((department) => department.id === selection.departmentId)) {
    return 'Департамент не найден';
  }
  if (selection.teamId !== null) {
    const team = directory.teams.find((item) => item.id === selection.teamId);
    if (!team) return 'Отдел не найден';
    if (selection.departmentId === null) return 'Сначала выберите департамент';
    if (team.departmentId !== selection.departmentId) {
      return `Отдел «${team.name}» не принадлежит выбранному департаменту`;
    }
  }
  if (selection.agentId !== null) {
    const agent = directory.agents.find((item) => item.id === selection.agentId);
    if (!agent) return 'Исполнитель не найден';
    if (selection.teamId === null) return 'Сначала выберите отдел исполнителя';
    if (agent.teamId !== selection.teamId) {
      return `Исполнитель «${agent.name}» не принадлежит выбранному отделу`;
    }
  }
  return null;
}

export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const rawTag of tags) {
    const tag = rawTag.trim().replace(/\s+/g, ' ');
    const key = tag.toLocaleLowerCase('ru-RU');
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    result.push(tag);
  }
  return result;
}

export function applicableCustomFields(
  fields: readonly CustomFieldDefinition[],
  departmentId: number | null,
) {
  return fields
    .filter((field) => field.enabled)
    .filter((field) => field.scope === 'global'
      || (departmentId !== null && field.departmentId === departmentId))
    .sort((left, right) => left.position - right.position || left.id - right.id);
}

function normalizeFieldValue(
  field: CustomFieldDefinition,
  value: CustomFieldValue,
): { value: CustomFieldValue; error?: never } | { value?: never; error: string } {
  if (value === null) return { value: null };
  switch (field.type) {
    case 'text':
    case 'textarea': {
      if (typeof value !== 'string') return { error: `Поле «${field.name}» должно содержать текст` };
      const normalized = value.trim();
      const maximum = field.type === 'text' ? 500 : 10_000;
      if (normalized.length > maximum) return { error: `Поле «${field.name}» превышает ${maximum} символов` };
      return { value: normalized };
    }
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return { error: `Поле «${field.name}» должно содержать число` };
      }
      return { value };
    case 'date': {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return { error: `Поле «${field.name}» должно содержать дату ГГГГ-ММ-ДД` };
      }
      const parsed = new Date(`${value}T00:00:00.000Z`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
        return { error: `Поле «${field.name}» содержит несуществующую дату` };
      }
      return { value };
    }
    case 'boolean':
      return typeof value === 'boolean'
        ? { value }
        : { error: `Поле «${field.name}» должно быть включено или выключено` };
    case 'single_select':
      if (typeof value !== 'string' || !field.options.includes(value)) {
        return { error: `Выберите допустимое значение поля «${field.name}»` };
      }
      return { value };
    case 'multi_select': {
      if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || !field.options.includes(item))) {
        return { error: `Выберите допустимые значения поля «${field.name}»` };
      }
      return { value: [...new Set(value)] };
    }
  }
}

export function validateCustomFieldPatch(
  fields: readonly CustomFieldDefinition[],
  currentValues: readonly TicketCustomFieldValue[],
  patch: readonly TicketCustomFieldValue[],
  departmentId: number | null,
): { values: TicketCustomFieldValue[]; error?: never } | { values?: never; error: string } {
  const visibleFields = applicableCustomFields(fields, departmentId);
  const visibleIds = new Set(visibleFields.map((field) => field.id));
  const merged = new Map(currentValues.map((item) => [item.fieldId, item.value]));
  const values: TicketCustomFieldValue[] = [];

  for (const item of patch) {
    const field = fields.find((candidate) => candidate.id === item.fieldId);
    if (!field || !visibleIds.has(item.fieldId)) {
      return { error: 'Настраиваемое поле недоступно для выбранного департамента' };
    }
    const normalized = normalizeFieldValue(field, item.value);
    if (normalized.error) return { error: normalized.error };
    merged.set(item.fieldId, normalized.value!);
    values.push({ fieldId: item.fieldId, value: normalized.value! });
  }

  for (const field of visibleFields) {
    if (!field.required) continue;
    const value = merged.get(field.id);
    if (value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0)) {
      return { error: `Заполните обязательное поле «${field.name}»` };
    }
  }
  return { values };
}

export function normalizeFieldOptions(type: CustomFieldDefinition['type'], options: readonly string[] = []) {
  if (type !== 'single_select' && type !== 'multi_select') return [];
  return [...new Set(options.map((option) => option.trim()).filter(Boolean))];
}
