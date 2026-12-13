import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { ATTACHMENT_MAX_BYTES } from "@contracts/attachments";
import { ApplicationError } from "../applicationError";
import { uploadTicketAttachment } from "../services/attachmentService";

export const attachmentRoutes = new Hono();

attachmentRoutes.post(
  "/upload",
  bodyLimit({ maxSize: ATTACHMENT_MAX_BYTES + 1024 * 1024, onError: (c) => c.json({ error: "Файл больше 100 МБ" }, 413) }),
  async (c) => {
    try {
      const body = await c.req.parseBody();
      const ticketId = Number(body.ticketId);
      const file = body.file;
      if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
        return c.json({ error: "Выберите файл" }, 400);
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const attachment = await uploadTicketAttachment({
        ticketId,
        fileName: file.name,
        mimeType: file.type,
        bytes,
      });
      return c.json({ attachment }, 201);
    } catch (error) {
      if (error instanceof ApplicationError) {
        const status = error.code === "NOT_FOUND" ? 404 : error.code === "PRECONDITION_FAILED" ? 412 : 400;
        return c.json({ error: error.message }, status);
      }
      throw error;
    }
  },
);
