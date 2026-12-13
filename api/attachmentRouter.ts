import { z } from "zod";
import { createRouter, publicQuery } from "./middleware";
import { getTicketAttachmentUrl } from "./services/attachmentService";

export const attachmentRouter = createRouter({
  url: publicQuery
    .input(z.object({ id: z.number().int().positive() }).strict())
    .query(({ input }) => getTicketAttachmentUrl(input.id)),
});
