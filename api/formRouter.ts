import { createRouter, publicQuery } from "./middleware";
import { formEnabledSchema, formUpdateSchema, formUpsertSchema } from "./validation/forms";
import {
  createFormScenario,
  listFormsScenario,
  setFormEnabledScenario,
  updateFormScenario,
} from "./services/formService";

export const formRouter = createRouter({
  list: publicQuery.query(() => listFormsScenario()),
  create: publicQuery
    .input(formUpsertSchema)
    .mutation(({ input }) => createFormScenario(input as Parameters<typeof createFormScenario>[0])),
  update: publicQuery
    .input(formUpdateSchema)
    .mutation(({ input }) => updateFormScenario(
      input.id,
      input.expectedVersion,
      input.patch as Parameters<typeof updateFormScenario>[2],
    )),
  setEnabled: publicQuery
    .input(formEnabledSchema)
    .mutation(({ input }) => setFormEnabledScenario(input.id, input.expectedVersion, input.enabled)),
});
