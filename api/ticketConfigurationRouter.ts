import { TRPCError } from '@trpc/server';
import { ApplicationError } from './applicationError';
import { createRouter, publicQuery } from './middleware';
import {
  createAgent,
  createCustomField,
  createDepartment,
  createLabel,
  createTeam,
  getTicketConfiguration,
  setAgentEnabled,
  setCustomFieldEnabled,
  setDepartmentEnabled,
  setLabelEnabled,
  setTeamEnabled,
  updateCustomField,
} from './queries/ticketConfiguration';
import {
  createAgentSchema,
  createCustomFieldSchema,
  createDepartmentSchema,
  createLabelSchema,
  createTeamSchema,
  entityEnabledSchema,
  updateCustomFieldSchema,
} from './validation/ticketConfiguration';

async function call<T>(operation: () => Promise<T> | T): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof ApplicationError)) throw error;
    const code = error.code === 'VALIDATION_ERROR' ? 'BAD_REQUEST' : error.code;
    throw new TRPCError({ code, message: error.message });
  }
}

export const ticketConfigurationRouter = createRouter({
  overview: publicQuery.query(() => getTicketConfiguration()),
  createDepartment: publicQuery.input(createDepartmentSchema)
    .mutation(({ input }) => call(() => createDepartment(input))),
  createTeam: publicQuery.input(createTeamSchema)
    .mutation(({ input }) => call(() => createTeam(input))),
  createAgent: publicQuery.input(createAgentSchema)
    .mutation(({ input }) => call(() => createAgent(input))),
  setDepartmentEnabled: publicQuery.input(entityEnabledSchema)
    .mutation(({ input }) => call(() => setDepartmentEnabled(input.id, input.enabled))),
  setTeamEnabled: publicQuery.input(entityEnabledSchema)
    .mutation(({ input }) => call(() => setTeamEnabled(input.id, input.enabled))),
  setAgentEnabled: publicQuery.input(entityEnabledSchema)
    .mutation(({ input }) => call(() => setAgentEnabled(input.id, input.enabled))),
  createLabel: publicQuery.input(createLabelSchema)
    .mutation(({ input }) => call(() => createLabel(input))),
  setLabelEnabled: publicQuery.input(entityEnabledSchema)
    .mutation(({ input }) => call(() => setLabelEnabled(input.id, input.enabled))),
  createField: publicQuery.input(createCustomFieldSchema)
    .mutation(({ input }) => call(() => createCustomField(input))),
  updateField: publicQuery.input(updateCustomFieldSchema)
    .mutation(({ input }) => call(() => updateCustomField(input))),
  setFieldEnabled: publicQuery.input(entityEnabledSchema)
    .mutation(({ input }) => call(() => setCustomFieldEnabled(input.id, input.enabled))),
});
