import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { ZodError } from "zod";
import { ApplicationError } from "../applicationError";
import {
  FormValidationError,
  getPublicFormScenario,
  linkFormAttachmentsScenario,
  submitPublicFormScenario,
} from "../services/formService";
import { formAttachSchema, formSubmissionSchema } from "../validation/forms";

export const formRoutes = new Hono();

// Публичная отправка доступна любому посетителю сайта — ограничиваем частоту по IP,
// чтобы форму нельзя было использовать для залпового создания заявок.
const SUBMISSION_LIMIT = 10;
const SUBMISSION_WINDOW_MS = 60_000;
const submissionWindows = new Map<string, { startedAt: number; count: number }>();

function clientIp(c: { req: { header: (name: string) => string | undefined } }) {
  return c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

function rateLimitByIp(ip: string): boolean {
  const now = Date.now();
  const current = submissionWindows.get(ip);
  if (!current || now - current.startedAt >= SUBMISSION_WINDOW_MS) {
    submissionWindows.set(ip, { startedAt: now, count: 1 });
  } else if (current.count >= SUBMISSION_LIMIT) {
    return false;
  } else {
    current.count += 1;
  }
  if (submissionWindows.size > 5000) {
    for (const [key, window] of submissionWindows) {
      if (now - window.startedAt >= SUBMISSION_WINDOW_MS) submissionWindows.delete(key);
    }
  }
  return true;
}

function errorResponse(c: Context, error: unknown) {
  if (error instanceof FormValidationError) {
    return c.json({ error: error.message, fieldErrors: error.fieldErrors }, 400);
  }
  if (error instanceof ZodError) {
    return c.json({ error: error.issues[0]?.message ?? "Проверьте данные запроса" }, 400);
  }
  if (error instanceof ApplicationError) {
    const status = error.code === "NOT_FOUND" ? 404
      : error.code === "CONFLICT" ? 409
      : error.code === "VALIDATION_ERROR" ? 400
      : 412;
    return c.json({ error: error.message }, status);
  }
  throw error;
}

// Публичное описание формы для страницы /forms/:slug и внешних встраиваний.
formRoutes.get("/:slug/public", async (c) => {
  try {
    return c.json({ form: await getPublicFormScenario(c.req.param("slug")) });
  } catch (error) {
    return errorResponse(c, error);
  }
});

formRoutes.post(
  "/:slug/submissions",
  bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ error: "Слишком большой запрос" }, 413) }),
  async (c) => {
    if (!rateLimitByIp(clientIp(c))) {
      return c.json({ error: "Слишком много отправок. Повторите через минуту." }, 429);
    }
    try {
      const body = formSubmissionSchema.parse(await c.req.json().catch(() => ({})));
      const result = await submitPublicFormScenario(c.req.param("slug"), body);
      return c.json(result, 201);
    } catch (error) {
      return errorResponse(c, error);
    }
  },
);

// Файлы формы: заявка уже создана, вложения загружены через /api/attachments/upload —
// осталось привязать их к первому сообщению заявки.
formRoutes.post(
  "/:slug/submissions/attach",
  bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: "Слишком большой запрос" }, 413) }),
  async (c) => {
    try {
      const body = formAttachSchema.parse(await c.req.json().catch(() => ({})));
      return c.json(await linkFormAttachmentsScenario(body));
    } catch (error) {
      return errorResponse(c, error);
    }
  },
);
