import { TRPCError } from '@trpc/server';
import { ApplicationError } from './applicationError';
import { createRouter, publicQuery } from './middleware';
import {
  assignClientGroup,
  createClientAutomation,
  createClientGroup,
  deleteClientAutomation,
  getClientsOverview,
  setClientAutomationEnabled,
} from './queries/clients';
import {
  assignClientGroupSchema,
  clientAutomationIdSchema,
  createClientAutomationSchema,
  createClientGroupSchema,
  setClientAutomationEnabledSchema,
} from './validation/clients';

async function call<T>(operation: () => Promise<T> | T): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof ApplicationError)) throw error;
    const code = error.code === 'VALIDATION_ERROR' ? 'BAD_REQUEST' : error.code;
    throw new TRPCError({ code, message: error.message });
  }
}

export const clientsRouter = createRouter({
  overview: publicQuery.query(() => getClientsOverview()),
  createGroup: publicQuery.input(createClientGroupSchema)
    .mutation(({ input }) => call(() => createClientGroup(input))),
  createAutomation: publicQuery.input(createClientAutomationSchema)
    .mutation(({ input }) => call(() => createClientAutomation(input))),
  assignGroup: publicQuery.input(assignClientGroupSchema)
    .mutation(({ input }) => call(() => assignClientGroup(input.contactId, input.groupId))),
  setAutomationEnabled: publicQuery.input(setClientAutomationEnabledSchema)
    .mutation(({ input }) => call(() => setClientAutomationEnabled(input.id, input.enabled))),
  deleteAutomation: publicQuery.input(clientAutomationIdSchema)
    .mutation(({ input }) => call(() => deleteClientAutomation(input.id))),
});
