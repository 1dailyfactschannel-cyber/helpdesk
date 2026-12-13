import { z } from "zod";
import { createRouter, publicQuery } from "./middleware";
import {
  createEmailTemplate,
  getSmtpStatus,
  listEmailTemplates,
  sendTestEmail,
  updateEmailTemplate,
} from "./queries/integrations";

const templateSchema = z.object({
  name: z.string().trim().min(2, "Укажите название шаблона").max(160),
  subject: z.string().trim().min(1, "Добавьте тему письма").max(240),
  body: z.string().trim().min(1, "Добавьте текст письма").max(100_000),
}).strict();

export const emailRouter = createRouter({
  status: publicQuery.query(() => getSmtpStatus()),
  listTemplates: publicQuery.query(() => listEmailTemplates()),
  createTemplate: publicQuery.input(templateSchema)
    .mutation(({ input }) => createEmailTemplate(input)),
  updateTemplate: publicQuery.input(z.object({
    id: z.string().trim().min(1).max(64),
    expectedVersion: z.number().int().positive(),
    template: templateSchema,
  }).strict()).mutation(({ input }) => updateEmailTemplate(input.id, input.expectedVersion, input.template)),
  sendTest: publicQuery.input(z.object({
    templateId: z.string().trim().min(1).max(64),
    recipient: z.string().trim().email("Укажите корректный email").max(320),
  }).strict()).mutation(({ input }) => sendTestEmail(input.templateId, input.recipient)),
});
