import { describe, expect, it } from 'vitest';
import type {
  CustomFieldDefinition,
  CustomFieldType,
  CustomFieldValue,
  OrgDepartment,
} from '@contracts/ticketConfiguration';
import {
  applicableCustomFields,
  normalizeFieldOptions,
  normalizeTags,
  resolveOrganizationSelection,
  validateCustomFieldPatch,
  validateOrganizationSelection,
} from './ticketMetadata';

const departments: OrgDepartment[] = [
  {
    id: 1,
    name: 'Поддержка',
    description: '',
    enabled: true,
    teams: [
      {
        id: 11,
        departmentId: 1,
        name: 'Первая линия',
        description: '',
        enabled: true,
        agents: [{ id: 111, teamId: 11, name: 'Мария', email: null, enabled: true }],
      },
      {
        id: 12,
        departmentId: 1,
        name: 'Платежи',
        description: '',
        enabled: true,
        agents: [{ id: 121, teamId: 12, name: 'Алексей', email: null, enabled: true }],
      },
    ],
  },
  {
    id: 2,
    name: 'Продажи',
    description: '',
    enabled: true,
    teams: [
      {
        id: 21,
        departmentId: 2,
        name: 'Продажи',
        description: '',
        enabled: true,
        agents: [{ id: 211, teamId: 21, name: 'Иван', email: null, enabled: true }],
      },
    ],
  },
];

const directory = {
  departments: departments.map((department) => ({
    id: department.id,
    name: department.name,
    description: department.description,
    enabled: department.enabled,
  })),
  teams: departments.flatMap((department) => department.teams.map((team) => ({
    id: team.id,
    departmentId: team.departmentId,
    name: team.name,
    description: team.description,
    enabled: team.enabled,
  }))),
  agents: departments.flatMap((department) => department.teams.flatMap((team) => team.agents)),
};

function field(
  id: number,
  type: CustomFieldType,
  overrides: Partial<CustomFieldDefinition> = {},
): CustomFieldDefinition {
  return {
    id,
    key: `field_${id}`,
    name: `Поле ${id}`,
    description: '',
    type,
    scope: 'global',
    departmentId: null,
    departmentName: null,
    required: false,
    enabled: true,
    options: [],
    position: id,
    version: 1,
    ...overrides,
  };
}

describe('ticket organization', () => {
  it('preserves compatible organization selection', () => {
    expect(resolveOrganizationSelection(
      { departmentId: 1, teamId: 11, agentId: 111 },
      { departmentId: 1 },
      directory,
    )).toEqual({ departmentId: 1, teamId: 11, agentId: 111 });
  });

  it('resets only incompatible descendants on department change', () => {
    expect(resolveOrganizationSelection(
      { departmentId: 1, teamId: 11, agentId: 111 },
      { departmentId: 2 },
      directory,
    )).toEqual({ departmentId: 2, teamId: null, agentId: null });
  });

  it('preserves the department and resets agent on team change', () => {
    expect(resolveOrganizationSelection(
      { departmentId: 1, teamId: 11, agentId: 111 },
      { teamId: 12 },
      directory,
    )).toEqual({ departmentId: 1, teamId: 12, agentId: null });
  });

  it('clears descendants when department is cleared', () => {
    expect(resolveOrganizationSelection(
      { departmentId: 1, teamId: 11, agentId: 111 },
      { departmentId: null },
      directory,
    )).toEqual({ departmentId: null, teamId: null, agentId: null });
  });

  it('rejects a team or agent from another branch', () => {
    expect(validateOrganizationSelection(
      { departmentId: 1, teamId: 21, agentId: null },
      directory,
    )).toMatch(/департаменту/i);
    expect(validateOrganizationSelection(
      { departmentId: 2, teamId: 21, agentId: 111 },
      directory,
    )).toMatch(/Исполнитель/);
    expect(validateOrganizationSelection(
      { departmentId: 1, teamId: null, agentId: 111 },
      directory,
    )).toMatch(/Сначала выберите отдел/);
  });

  it('normalizes and deduplicates tags case-insensitively', () => {
    expect(normalizeTags(['  Платёж   не прошёл ', 'платёж не прошёл', 'VIP', 'vip', ' Срочно ']))
      .toEqual(['Платёж не прошёл', 'VIP', 'Срочно']);
  });
});

describe('custom fields', () => {
  it('filters by scope, enabled state and department', () => {
    const fields = [
      field(3, 'text'),
      field(1, 'text', { scope: 'department', departmentId: 1 }),
      field(2, 'text', { scope: 'department', departmentId: 2 }),
      field(4, 'text', { enabled: false }),
    ];
    expect(applicableCustomFields(fields, 1).map((item) => item.id)).toEqual([1, 3]);
    expect(applicableCustomFields(fields, 2).map((item) => item.id)).toEqual([2, 3]);
  });

  it.each<[CustomFieldType, CustomFieldValue]>([
    ['text', 'значение'],
    ['textarea', 'длинное\nзначение'],
    ['number', 12.5],
    ['date', '2026-02-28'],
    ['single_select', 'A'],
    ['multi_select', ['A', 'B']],
    ['boolean', false],
  ])('accepts valid %s value', (type, value) => {
    const definition = field(1, type, ['single_select', 'multi_select'].includes(type)
      ? { options: ['A', 'B'] }
      : {});
    expect(validateCustomFieldPatch([definition], [], [{ fieldId: 1, value }], null))
      .toEqual({ values: [{ fieldId: 1, value }] });
  });

  it.each<[CustomFieldType, CustomFieldValue]>([
    ['text', 12],
    ['textarea', true],
    ['number', '12'],
    ['date', '2026-02-30'],
    ['single_select', 'C'],
    ['multi_select', ['A', 'C']],
    ['boolean', 'false'],
  ])('rejects invalid %s value', (type, value) => {
    const definition = field(1, type, ['single_select', 'multi_select'].includes(type)
      ? { options: ['A', 'B'] }
      : {});
    expect(validateCustomFieldPatch([definition], [], [{ fieldId: 1, value }], null).error)
      .toBeTruthy();
  });

  it('rejects impossible calendar dates', () => {
    expect(validateCustomFieldPatch(
      [field(1, 'date')], [], [{ fieldId: 1, value: '2025-02-29' }], null,
    ).error).toMatch(/несуществующую дату/);
  });

  it('validates required fields after merging current values', () => {
    const definitions = [field(1, 'text', { required: true }), field(2, 'number')];
    expect(validateCustomFieldPatch(
      definitions,
      [{ fieldId: 1, value: 'Уже заполнено' }],
      [{ fieldId: 2, value: 5 }],
      null,
    ).error).toBeUndefined();
    expect(validateCustomFieldPatch(definitions, [], [{ fieldId: 2, value: 5 }], null).error)
      .toMatch(/обязательное/);
  });

  it('clears optional values with null but not required values', () => {
    expect(validateCustomFieldPatch(
      [field(1, 'text')],
      [{ fieldId: 1, value: 'old' }],
      [{ fieldId: 1, value: null }],
      null,
    )).toEqual({ values: [{ fieldId: 1, value: null }] });
    expect(validateCustomFieldPatch(
      [field(1, 'text', { required: true })],
      [{ fieldId: 1, value: 'old' }],
      [{ fieldId: 1, value: null }],
      null,
    ).error).toMatch(/обязательное/);
  });

  it('rejects fields outside the selected department', () => {
    expect(validateCustomFieldPatch(
      [field(1, 'text', { scope: 'department', departmentId: 2 })],
      [],
      [{ fieldId: 1, value: 'test' }],
      1,
    ).error).toMatch(/недоступно/);
  });

  it('normalizes list options and rejects options for scalar fields', () => {
    expect(normalizeFieldOptions('single_select', [' A ', 'A', 'B'])).toEqual(['A', 'B']);
    expect(normalizeFieldOptions('text', ['A'])).toEqual([]);
  });
});
