import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { ApplicationError } from "../applicationError";
import { receiveAuthenticatedChannelEvent } from "../services/channelService";

export const channelWebhookRoutes = new Hono();

channelWebhookRoutes.post(
  "/:id",
  bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ ok: false, error: "Payload too large" }, 413) }),
  async (c) => {
    const accountId = Number(c.req.param("id"));
    if (!Number.isInteger(accountId) || accountId <= 0) return c.json({ ok: false, error: "Not Found" }, 404);
    let payload: unknown;
    try {
      payload = await c.req.json();
    } catch {
      return c.json({ ok: false, error: "Invalid JSON" }, 400);
    }
    try {
      const result = await receiveAuthenticatedChannelEvent(accountId, {
        telegram: c.req.header("X-Telegram-Bot-Api-Secret-Token"),
        max: c.req.header("X-Max-Bot-Api-Secret"),
      }, payload);
      if (result.disabled) return c.json({ ok: true, ignored: "disabled" });
      c.header("X-Correlation-Id", result.event.id);
      return c.json({ ok: true, eventId: result.event.id, duplicate: result.duplicate });
    } catch (error) {
      if (error instanceof ApplicationError) {
        if (error.code === "NOT_FOUND") return c.json({ ok: false, error: "Not Found" }, 404);
        if (error.code === "FORBIDDEN") return c.json({ ok: false, error: "Unauthorized" }, 401);
        if (error.code === "VALIDATION_ERROR") return c.json({ ok: false, error: error.message }, 400);
      }
      throw error;
    }
  },
);
