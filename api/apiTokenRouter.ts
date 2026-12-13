import { z } from "zod";
import { API_SCOPES } from "@contracts/integrations";
import { createRouter, publicQuery } from "./middleware";
import { createApiToken, listApiTokens, revokeApiToken } from "./queries/integrations";

const scopesSchema = z.array(z.enum(API_SCOPES)).min(1).max(2)
  .refine((scopes) => new Set(scopes).size === scopes.length, "Права не должны повторяться");

export const apiTokenRouter = createRouter({
  list: publicQuery.query(() => listApiTokens()),
  create: publicQuery.input(z.object({
    name: z.string().trim().min(2, "Укажите название токена").max(160),
    scopes: scopesSchema,
    expiresInDays: z.union([z.literal(30), z.literal(90), z.literal(365)]),
  }).strict()).mutation(({ input }) => createApiToken(input)),
  revoke: publicQuery.input(z.object({ id: z.number().int().positive() }).strict())
    .mutation(({ input }) => revokeApiToken(input.id)),
});
