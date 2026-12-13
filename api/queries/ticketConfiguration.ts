import { and, asc, eq } from 'drizzle-orm';
import type {
  CreateAgentInput,
  CreateCustomFieldInput,
  CreateDepartmentInput,
  CreateLabelInput,
  CreateTeamInput,
  CustomFieldDefinition,
  TicketConfigurationOverview,
  UpdateCustomFieldInput,
} from '@contracts/ticketConfiguration';
import {
  customFieldDefinitions,
  orgAgents,
  orgDepartments,
  orgTeams,
  ticketLabels,
} from '@db/schema';
import { ApplicationError } from '../applicationError';
import { normalizeFieldOptions } from '../domain/ticketMetadata';
import { getDb } from './connection';

type Database = ReturnType<typeof getDb>;
type DbExecutor = Pick<Database, 'select'>;

export async function getTicketConfiguration(
  executor: DbExecutor = getDb(),
): Promise<TicketConfigurationOverview> {
  const [departmentRows, teamRows, agentRows, labelRows, fieldRows] = await Promise.all([
    executor.select().from(orgDepartments).orderBy(asc(orgDepartments.name), asc(orgDepartments.id)),
    executor.select().from(orgTeams).orderBy(asc(orgTeams.name), asc(orgTeams.id)),
    executor.select().from(orgAgents).orderBy(asc(orgAgents.name), asc(orgAgents.id)),
    executor.select().from(ticketLabels).orderBy(asc(ticketLabels.name), asc(ticketLabels.id)),
    executor.select().from(customFieldDefinitions).orderBy(asc(customFieldDefinitions.position), asc(customFieldDefinitions.id)),
  ]);
  const departmentMap = new Map(departmentRows.map((department) => [department.id, department]));

  return {
    departments: departmentRows.map((department) => ({
      id: department.id,
      name: department.name,
      description: department.description,
      enabled: department.enabled,
      teams: teamRows.filter((team) => team.departmentId === department.id).map((team) => ({
        id: team.id,
        departmentId: team.departmentId,
        name: team.name,
        description: team.description,
        enabled: team.enabled,
        agents: agentRows.filter((agent) => agent.teamId === team.id).map((agent) => ({
          id: agent.id,
          teamId: agent.teamId,
          name: agent.name,
          email: agent.email,
          enabled: agent.enabled,
        })),
      })),
    })),
    labels: labelRows.map((label) => ({
      id: label.id,
      name: label.name,
      color: label.color,
      enabled: label.enabled,
    })),
    fields: fieldRows.map((field) => ({
      id: field.id,
      key: field.key,
      name: field.name,
      description: field.description,
      type: field.type,
      scope: field.scope,
      departmentId: field.departmentId,
      departmentName: field.departmentId ? departmentMap.get(field.departmentId)?.name ?? null : null,
      required: field.required,
      enabled: field.enabled,
      options: field.options,
      position: field.position,
      version: field.version,
    })),
  };
}

export async function createDepartment(input: CreateDepartmentInput) {
  const db = getDb();
  const [existing] = await db.select({ id: orgDepartments.id }).from(orgDepartments)
    .where(eq(orgDepartments.name, input.name)).limit(1);
  if (existing) throw new ApplicationError('CONFLICT', 'Департамент с таким названием уже существует');
  const [created] = await db.insert(orgDepartments).values({
    name: input.name,
    description: input.description ?? '',
  }).$returningId();
  return { id: created.id };
}

export async function createTeam(input: CreateTeamInput) {
  const db = getDb();
  const [department] = await db.select({ id: orgDepartments.id }).from(orgDepartments)
    .where(eq(orgDepartments.id, input.departmentId)).limit(1);
  if (!department) throw new ApplicationError('NOT_FOUND', 'Департамент не найден');
  const [existing] = await db.select({ id: orgTeams.id }).from(orgTeams)
    .where(and(eq(orgTeams.departmentId, input.departmentId), eq(orgTeams.name, input.name))).limit(1);
  if (existing) throw new ApplicationError('CONFLICT', 'В этом департаменте уже есть отдел с таким названием');
  const [created] = await db.insert(orgTeams).values({
    departmentId: input.departmentId,
    name: input.name,
    description: input.description ?? '',
  }).$returningId();
  return { id: created.id };
}

export async function createAgent(input: CreateAgentInput) {
  const db = getDb();
  const [team] = await db.select({ id: orgTeams.id }).from(orgTeams)
    .where(eq(orgTeams.id, input.teamId)).limit(1);
  if (!team) throw new ApplicationError('NOT_FOUND', 'Отдел не найден');
  const [existing] = await db.select({ id: orgAgents.id }).from(orgAgents)
    .where(and(eq(orgAgents.teamId, input.teamId), eq(orgAgents.name, input.name))).limit(1);
  if (existing) throw new ApplicationError('CONFLICT', 'В этом отделе уже есть такой исполнитель');
  const [created] = await db.insert(orgAgents).values({
    teamId: input.teamId,
    name: input.name,
    email: input.email ?? null,
  }).$returningId();
  return { id: created.id };
}

export async function setDepartmentEnabled(id: number, enabled: boolean) {
  const [result] = await getDb().update(orgDepartments).set({ enabled, updatedAt: new Date() })
    .where(eq(orgDepartments.id, id));
  if (result.affectedRows !== 1) throw new ApplicationError('NOT_FOUND', 'Департамент не найден');
}

export async function setTeamEnabled(id: number, enabled: boolean) {
  const [result] = await getDb().update(orgTeams).set({ enabled, updatedAt: new Date() })
    .where(eq(orgTeams.id, id));
  if (result.affectedRows !== 1) throw new ApplicationError('NOT_FOUND', 'Отдел не найден');
}

export async function setAgentEnabled(id: number, enabled: boolean) {
  const [result] = await getDb().update(orgAgents).set({ enabled, updatedAt: new Date() })
    .where(eq(orgAgents.id, id));
  if (result.affectedRows !== 1) throw new ApplicationError('NOT_FOUND', 'Исполнитель не найден');
}

export async function createLabel(input: CreateLabelInput) {
  const db = getDb();
  const [existing] = await db.select({ id: ticketLabels.id }).from(ticketLabels)
    .where(eq(ticketLabels.name, input.name)).limit(1);
  if (existing) throw new ApplicationError('CONFLICT', 'Метка с таким названием уже существует');
  const [created] = await db.insert(ticketLabels).values({
    name: input.name,
    color: input.color.toUpperCase(),
  }).$returningId();
  return { id: created.id };
}

export async function setLabelEnabled(id: number, enabled: boolean) {
  const [result] = await getDb().update(ticketLabels).set({ enabled, updatedAt: new Date() })
    .where(eq(ticketLabels.id, id));
  if (result.affectedRows !== 1) throw new ApplicationError('NOT_FOUND', 'Метка не найдена');
}

async function validateFieldDepartment(
  db: DbExecutor,
  input: Pick<CreateCustomFieldInput, 'scope' | 'departmentId'>,
) {
  if (input.scope === 'global') return;
  const [department] = await db.select({ id: orgDepartments.id }).from(orgDepartments)
    .where(eq(orgDepartments.id, input.departmentId!)).limit(1);
  if (!department) throw new ApplicationError('NOT_FOUND', 'Департамент для поля не найден');
}

export async function createCustomField(input: CreateCustomFieldInput) {
  const db = getDb();
  await validateFieldDepartment(db, input);
  const [existing] = await db.select({ id: customFieldDefinitions.id }).from(customFieldDefinitions)
    .where(eq(customFieldDefinitions.key, input.key)).limit(1);
  if (existing) throw new ApplicationError('CONFLICT', 'Поле с таким ключом уже существует');
  const positions = await db.select({ position: customFieldDefinitions.position }).from(customFieldDefinitions);
  const position = Math.max(0, ...positions.map((field) => field.position)) + 10;
  const [created] = await db.insert(customFieldDefinitions).values({
    key: input.key,
    name: input.name,
    description: input.description ?? '',
    type: input.type,
    scope: input.scope,
    departmentId: input.scope === 'department' ? input.departmentId! : null,
    required: input.required,
    options: normalizeFieldOptions(input.type, input.options),
    position,
  }).$returningId();
  return { id: created.id };
}

export async function updateCustomField(input: UpdateCustomFieldInput) {
  const db = getDb();
  await validateFieldDepartment(db, input);
  const [current] = await db.select().from(customFieldDefinitions)
    .where(eq(customFieldDefinitions.id, input.id)).limit(1);
  if (!current) throw new ApplicationError('NOT_FOUND', 'Настраиваемое поле не найдено');
  if (current.version !== input.expectedVersion) {
    throw new ApplicationError('CONFLICT', 'Поле уже изменено в другой сессии. Обновите настройки и повторите.');
  }
  const [result] = await db.update(customFieldDefinitions).set({
    name: input.name,
    description: input.description ?? '',
    scope: input.scope,
    departmentId: input.scope === 'department' ? input.departmentId! : null,
    required: input.required,
    options: normalizeFieldOptions(input.type, input.options),
    position: input.position,
    version: current.version + 1,
    updatedAt: new Date(),
  }).where(and(
    eq(customFieldDefinitions.id, input.id),
    eq(customFieldDefinitions.version, input.expectedVersion),
  ));
  if (result.affectedRows !== 1) {
    throw new ApplicationError('CONFLICT', 'Поле уже изменено в другой сессии. Обновите настройки и повторите.');
  }
}

export async function setCustomFieldEnabled(id: number, enabled: boolean) {
  const [result] = await getDb().update(customFieldDefinitions).set({
    enabled,
    version: (await getCurrentFieldVersion(id)) + 1,
    updatedAt: new Date(),
  }).where(eq(customFieldDefinitions.id, id));
  if (result.affectedRows !== 1) throw new ApplicationError('NOT_FOUND', 'Настраиваемое поле не найдено');
}

async function getCurrentFieldVersion(id: number) {
  const [field] = await getDb().select({ version: customFieldDefinitions.version })
    .from(customFieldDefinitions).where(eq(customFieldDefinitions.id, id)).limit(1);
  if (!field) throw new ApplicationError('NOT_FOUND', 'Настраиваемое поле не найдено');
  return field.version;
}

export async function getDefaultOrganization(executor: DbExecutor = getDb()) {
  const configuration = await getTicketConfiguration(executor);
  for (const department of configuration.departments) {
    const team = department.teams.find((item) => item.name === 'Поддержка продукта');
    if (!team) continue;
    const agent = team.agents.find((item) => item.name === 'Алексей Морозов');
    return {
      departmentId: department.id,
      teamId: team.id,
      agentId: agent?.id ?? null,
    };
  }
  const department = configuration.departments.find((item) => item.enabled) ?? configuration.departments[0];
  const team = department?.teams.find((item) => item.enabled) ?? department?.teams[0];
  return {
    departmentId: department?.id ?? null,
    teamId: team?.id ?? null,
    agentId: null,
  };
}

export function flattenConfiguration(configuration: TicketConfigurationOverview) {
  return {
    departments: configuration.departments,
    teams: configuration.departments.flatMap((department) => department.teams),
    agents: configuration.departments.flatMap((department) => department.teams.flatMap((team) => team.agents)),
  };
}

export function fieldFromConfiguration(
  configuration: TicketConfigurationOverview,
  id: number,
): CustomFieldDefinition | undefined {
  return configuration.fields.find((field) => field.id === id);
}
