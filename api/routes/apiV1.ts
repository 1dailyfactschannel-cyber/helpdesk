import { createHash } from "node:crypto";
import { Hono } from "hono";
import type { Context, Next } from "hono";
import { bodyLimit } from "hono/body-limit";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { CHANNELS, PRIORITIES, TICKET_STATUSES, WORK_MODES } from "@contracts/helpdesk";
import type { ApiScope } from "@contracts/integrations";
import type { ApiTokenRecord } from "@db/schema";
import {
  addTicketMessage,
  createTicket,
  getWorkspaceTicket,
  listApiTickets,
  listTicketActivity,
  updateTicket,
} from "../services/ticketService";
import {
  createMessageSchema,
  createTicketSchema,
  ticketPatchShape,
} from "../validation/tickets";
import {
  authenticateApiToken,
  completeApiIdempotency,
  getApiIdempotency,
  releaseApiIdempotency,
  reserveApiIdempotency,
} from "../queries/integrations";

type ApiVariables = { apiToken: ApiTokenRecord };
type ApiContext = Context<{ Variables: ApiVariables }>;

const updateTicketSchema = z.object({
  expectedVersion: z.number().int().positive(),
  ...ticketPatchShape,
}).strict().refine((value) => Object.keys(value).length > 1, "Передайте хотя бы одно изменение");

const createApiMessageSchema = createMessageSchema.extend({
  expectedVersion: z.number().int().positive(),
  kind: z.enum(["operator", "note"]),
}).strict();

const listQuerySchema = z.object({
  status: z.union([z.enum(TICKET_STATUSES), z.literal("open")]).optional(),
  assignee: z.string().trim().min(1).max(160).optional(),
  workMode: z.enum(WORK_MODES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

const idSchema = z.coerce.number().int().positive();
const jsonLimit = bodyLimit({ maxSize: 128 * 1024, onError: (c) => c.body(null, 413) });

export const apiV1Routes = new Hono<{ Variables: ApiVariables }>();

function errorBody(message: string, code: string) {
  return { error: message, code };
}

function domainError(c: ApiContext, error: unknown) {
  if (!(error instanceof TRPCError)) throw error;
  if (error.code === "NOT_FOUND") return c.json(errorBody(error.message, "NOT_FOUND"), 404);
  if (error.code === "CONFLICT") return c.json(errorBody(error.message, "CONFLICT"), 409);
  if (error.code === "PRECONDITION_FAILED") return c.json(errorBody(error.message, "PRECONDITION_FAILED"), 412);
  return c.json(errorBody(error.message, "BAD_REQUEST"), 400);
}

async function readJson(c: ApiContext): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Тело запроса должно содержать корректный JSON" });
  }
}

function validationError(c: ApiContext, message?: string) {
  return c.json(errorBody(message || "Некорректные параметры запроса", "VALIDATION_ERROR"), 400);
}

function requireScope(scope: ApiScope) {
  return async (c: ApiContext, next: Next) => {
    if (!c.get("apiToken").scopes.includes(scope)) {
      return c.json(errorBody(`Недостаточно прав: требуется ${scope}`, "INSUFFICIENT_SCOPE"), 403);
    }
    await next();
  };
}

const requestWindows = new Map<number, { startedAt: number; count: number }>();
const RATE_LIMIT = 120;
const RATE_WINDOW_MS = 60_000;

async function rateLimit(c: ApiContext, next: Next) {
  const tokenId = c.get("apiToken").id;
  const now = Date.now();
  const current = requestWindows.get(tokenId);
  if (!current || now - current.startedAt >= RATE_WINDOW_MS) {
    requestWindows.set(tokenId, { startedAt: now, count: 1 });
    c.header("X-RateLimit-Limit", String(RATE_LIMIT));
    c.header("X-RateLimit-Remaining", String(RATE_LIMIT - 1));
    await next();
    return;
  }
  if (current.count >= RATE_LIMIT) {
    const retryAfter = Math.max(1, Math.ceil((current.startedAt + RATE_WINDOW_MS - now) / 1000));
    c.header("Retry-After", String(retryAfter));
    return c.json(errorBody("Превышен лимит запросов. Повторите позже.", "RATE_LIMITED"), 429);
  }
  current.count += 1;
  c.header("X-RateLimit-Limit", String(RATE_LIMIT));
  c.header("X-RateLimit-Remaining", String(RATE_LIMIT - current.count));
  if (requestWindows.size > 1000) {
    for (const [id, window] of requestWindows) {
      if (now - window.startedAt >= RATE_WINDOW_MS) requestWindows.delete(id);
    }
  }
  await next();
}

async function authenticate(c: ApiContext, next: Next) {
  const authorization = c.req.header("Authorization");
  const match = authorization?.match(/^Bearer\s+([^\s]+)$/i);
  if (!match) {
    c.header("WWW-Authenticate", "Bearer");
    return c.json(errorBody("Передайте токен в заголовке Authorization: Bearer …", "UNAUTHORIZED"), 401);
  }
  const token = await authenticateApiToken(match[1]);
  if (!token) {
    c.header("WWW-Authenticate", "Bearer");
    return c.json(errorBody("Токен недействителен, отозван или истёк", "UNAUTHORIZED"), 401);
  }
  c.set("apiToken", token);
  await next();
}

apiV1Routes.use("/tickets", authenticate, rateLimit);
apiV1Routes.use("/tickets/*", authenticate, rateLimit);

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

function requestHash(value: unknown) {
  return createHash("sha256").update(stableStringify(value)).digest("hex");
}

async function replayIdempotency(c: ApiContext, key: string, hash: string) {
  const existing = await getApiIdempotency(c.get("apiToken").id, key);
  if (!existing) return null;
  if (existing.requestHash !== hash) {
    return c.json(errorBody("Этот Idempotency-Key уже использован с другим телом запроса", "IDEMPOTENCY_CONFLICT"), 409);
  }
  if (existing.responseStatus === null || existing.responseBody === undefined) {
    return c.json(errorBody("Предыдущий запрос с этим ключом ещё выполняется", "IDEMPOTENCY_IN_PROGRESS"), 409);
  }
  return new Response(JSON.stringify(existing.responseBody), {
    status: existing.responseStatus,
    headers: { "Content-Type": "application/json; charset=UTF-8", "Idempotency-Replayed": "true" },
  });
}

const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "Helpdesk REST API",
    version: "1.0.0",
    description: "Внешний API заявок. Аутентификация — Bearer token; POST /tickets поддерживает Idempotency-Key.",
  },
  servers: [{ url: "/api/v1" }],
  security: [{ bearerAuth: [] }],
  components: {
    securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "token" } },
    schemas: {
      Error: {
        type: "object",
        required: ["error", "code"],
        properties: { error: { type: "string" }, code: { type: "string" } },
      },
      TicketCreate: {
        type: "object",
        required: ["customer", "subject", "text", "channel", "priority"],
        properties: {
          customer: { type: "string" }, subject: { type: "string" }, text: { type: "string" },
          channel: { type: "string", enum: [...CHANNELS] },
          priority: { type: "string", enum: [...PRIORITIES] },
          email: { type: "string", format: "email" }, phone: { type: "string" }, handle: { type: "string" },
        },
      },
      TicketPatch: {
        type: "object",
        required: ["expectedVersion"],
        properties: {
          expectedVersion: { type: "integer", minimum: 1 },
          status: { type: "string", enum: [...TICKET_STATUSES] },
          assignee: { type: "string" }, group: { type: "string" },
          priority: { type: "string", enum: [...PRIORITIES] },
          unread: { type: "integer", minimum: 0 },
          workMode: { type: "string", enum: [...WORK_MODES] },
          departmentId: { type: ["integer", "null"], minimum: 1 },
          teamId: { type: ["integer", "null"], minimum: 1 },
          agentId: { type: ["integer", "null"], minimum: 1 },
          tags: { type: "array", maxItems: 12, items: { type: "string", maxLength: 40 } },
          labelIds: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "integer", minimum: 1 } },
          customFields: {
            type: "array",
            maxItems: 100,
            items: {
              type: "object",
              required: ["fieldId", "value"],
              properties: {
                fieldId: { type: "integer", minimum: 1 },
                value: { description: "string, number, boolean, string[] или null — проверяется по типу поля" },
              },
            },
          },
        },
      },
      MessageCreate: {
        type: "object",
        required: ["expectedVersion", "kind", "text"],
        properties: {
          expectedVersion: { type: "integer", minimum: 1 },
          kind: { type: "string", enum: ["operator", "note"] },
          text: { type: "string" }, attachmentName: { type: "string" },
        },
      },
    },
  },
  paths: {
    "/tickets": {
      get: {
        summary: "Список активных заявок",
        parameters: [
          { name: "status", in: "query", schema: { type: "string", enum: ["open", ...TICKET_STATUSES] } },
          { name: "assignee", in: "query", schema: { type: "string" } },
          { name: "workMode", in: "query", schema: { type: "string", enum: [...WORK_MODES] } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
          { name: "offset", in: "query", schema: { type: "integer", minimum: 0, default: 0 } },
        ],
        responses: { "200": { description: "Список заявок" }, "401": { description: "Нет доступа" }, "429": { description: "Лимит запросов" } },
      },
      post: {
        summary: "Создать заявку",
        parameters: [{ name: "Idempotency-Key", in: "header", required: false, schema: { type: "string", maxLength: 128 } }],
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/TicketCreate" } } } },
        responses: { "201": { description: "Заявка создана" }, "400": { description: "Ошибка валидации" }, "403": { description: "Нужно право tickets:write" }, "409": { description: "Конфликт идемпотентности" } },
      },
    },
    "/tickets/{id}": {
      get: {
        summary: "Получить заявку",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
        responses: { "200": { description: "Заявка" }, "404": { description: "Не найдена" } },
      },
      patch: {
        summary: "Изменить заявку с проверкой версии",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/TicketPatch" } } } },
        responses: { "200": { description: "Заявка обновлена" }, "409": { description: "Конфликт версии" } },
      },
    },
    "/tickets/{id}/messages": {
      get: {
        summary: "Переписка заявки",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
        responses: { "200": { description: "Сообщения" }, "404": { description: "Не найдена" } },
      },
      post: {
        summary: "Добавить ответ или заметку",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/MessageCreate" } } } },
        responses: { "201": { description: "Сообщение добавлено" }, "409": { description: "Конфликт версии" } },
      },
    },
    "/tickets/{id}/activity": {
      get: {
        summary: "Журнал событий заявки: действия, перемещения, доставка ответов — с точностью до секунд",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
        responses: { "200": { description: "События в хронологическом порядке" }, "404": { description: "Не найдена" } },
      },
    },
  },
} as const;

apiV1Routes.get("/openapi.json", (c) => c.json(openApiDocument));

apiV1Routes.get("/tickets", requireScope("tickets:read"), async (c) => {
  const parsed = listQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return validationError(c, parsed.error.issues[0]?.message);
  const items = await listApiTickets(parsed.data);
  return c.json({ items, limit: parsed.data.limit, offset: parsed.data.offset });
});

apiV1Routes.post("/tickets", requireScope("tickets:write"), jsonLimit, async (c) => {
  try {
    const parsed = createTicketSchema.safeParse(await readJson(c));
    if (!parsed.success) return validationError(c, parsed.error.issues[0]?.message);
    const idempotencyKey = c.req.header("Idempotency-Key")?.trim();
    if (idempotencyKey && (idempotencyKey.length < 1 || idempotencyKey.length > 128)) {
      return validationError(c, "Idempotency-Key должен содержать от 1 до 128 символов");
    }
    const hash = requestHash(parsed.data);
    if (idempotencyKey) {
      const replay = await replayIdempotency(c, idempotencyKey, hash);
      if (replay) return replay;
    }

    let reservationId: number | null = null;
    if (idempotencyKey) {
      try {
        reservationId = await reserveApiIdempotency(c.get("apiToken").id, idempotencyKey, hash);
      } catch (error) {
        const replay = await replayIdempotency(c, idempotencyKey, hash);
        if (replay) return replay;
        throw error;
      }
    }

    let item;
    try {
      item = await createTicket(parsed.data, "api");
    } catch (error) {
      if (reservationId !== null) await releaseApiIdempotency(reservationId).catch(() => undefined);
      throw error;
    }
    const response = { item };
    if (reservationId !== null) await completeApiIdempotency(reservationId, 201, response);
    return c.json(response, 201);
  } catch (error) {
    return domainError(c, error);
  }
});

apiV1Routes.get("/tickets/:id", requireScope("tickets:read"), async (c) => {
  try {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return validationError(c, "Некорректный номер заявки");
    return c.json({ item: await getWorkspaceTicket(id.data) });
  } catch (error) {
    return domainError(c, error);
  }
});

apiV1Routes.patch("/tickets/:id", requireScope("tickets:write"), jsonLimit, async (c) => {
  try {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return validationError(c, "Некорректный номер заявки");
    const parsed = updateTicketSchema.safeParse(await readJson(c));
    if (!parsed.success) return validationError(c, parsed.error.issues[0]?.message);
    const { expectedVersion, ...patch } = parsed.data;
    return c.json({ item: await updateTicket(id.data, expectedVersion, patch, "api") });
  } catch (error) {
    return domainError(c, error);
  }
});

apiV1Routes.get("/tickets/:id/messages", requireScope("tickets:read"), async (c) => {
  try {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return validationError(c, "Некорректный номер заявки");
    const ticket = await getWorkspaceTicket(id.data);
    return c.json({ items: ticket.messages, version: ticket.version });
  } catch (error) {
    return domainError(c, error);
  }
});

apiV1Routes.get("/tickets/:id/activity", requireScope("tickets:read"), async (c) => {
  try {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return validationError(c, "Некорректный номер заявки");
    return c.json({ items: await listTicketActivity(id.data) });
  } catch (error) {
    return domainError(c, error);
  }
});

apiV1Routes.post("/tickets/:id/messages", requireScope("tickets:write"), jsonLimit, async (c) => {
  try {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return validationError(c, "Некорректный номер заявки");
    const parsed = createApiMessageSchema.safeParse(await readJson(c));
    if (!parsed.success) return validationError(c, parsed.error.issues[0]?.message);
    const { expectedVersion, ...message } = parsed.data;
    return c.json({ item: await addTicketMessage(id.data, expectedVersion, message) }, 201);
  } catch (error) {
    return domainError(c, error);
  }
});
