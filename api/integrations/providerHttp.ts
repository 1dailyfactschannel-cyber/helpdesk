import { ATTACHMENT_MAX_BYTES } from "@contracts/attachments";
import { ProviderRequestError } from "./types";

const PROVIDER_TIMEOUT_MS = 8_000;

function sanitizedMessage(value: unknown, fallback: string) {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 300) : fallback;
}

function redactProviderSecrets(body: Record<string, unknown>, input: {
  url: string;
  headers?: Record<string, string>;
}) {
  const telegramToken = input.url.match(/\/bot([^/]+)\//)?.[1];
  const secrets = [telegramToken, input.headers?.Authorization].filter((value): value is string => Boolean(value));
  const redact = (value: unknown) => {
    if (typeof value !== "string") return value;
    return secrets.reduce((text, secret) => text.split(secret).join("[скрыто]"), value);
  };
  if (body.description !== undefined) body.description = redact(body.description);
  if (body.message !== undefined) body.message = redact(body.message);
  if (body.code === "attachment.not.ready") body.message = "Вложение ещё обрабатывается провайдером";
}

export async function providerRequest(input: {
  url: string;
  method?: "GET" | "POST" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  provider: "Telegram" | "MAX";
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<Response> {
  let response: Response;
  const isForm = typeof FormData !== "undefined" && input.body instanceof FormData;
  const timeoutMs = input.timeoutMs ?? PROVIDER_TIMEOUT_MS;
  try {
    response = await (input.fetchImpl ?? fetch)(input.url, {
      method: input.method ?? "GET",
      body: input.body === undefined ? undefined : isForm ? input.body as FormData : JSON.stringify(input.body),
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: "application/json",
        ...(input.body === undefined || isForm ? {} : { "Content-Type": "application/json; charset=utf-8" }),
        "User-Agent": "Helpdesk-Channels/1.0",
        ...input.headers,
      },
    });
  } catch {
    throw new ProviderRequestError(input.provider === "MAX"
      ? "MAX API недоступен. Проверьте сеть и доверенный корневой сертификат Минцифры на сервере"
      : "Telegram Bot API недоступен. Проверьте сеть и TLS на сервере");
  }

  if (response.status < 200 || response.status >= 300) {
    let body: Record<string, unknown> = {};
    try {
      const parsed: unknown = await response.json();
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
    } catch {
      // Provider errors are classified by HTTP status; response bodies are never persisted.
    }
    redactProviderSecrets(body, input);
    const parameters = body.parameters && typeof body.parameters === "object"
      ? body.parameters as Record<string, unknown>
      : null;
    const retryAfter = Number(parameters?.retry_after ?? body.retry_after);
    const notReady = body.code === "attachment.not.ready";
    throw new ProviderRequestError(
      notReady ? "MAX ещё обрабатывает вложение" : sanitizedMessage(body.description ?? body.message, `${input.provider} вернул HTTP ${response.status}`),
      notReady ? 503 : response.status,
      notReady ? 5 : Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
    );
  }
  return response;
}

export async function providerJson(input: Parameters<typeof providerRequest>[0]): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await providerRequest(input);
  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = await response.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
  } catch {
    // Successful empty responses are accepted; provider-specific result parsing follows.
  }
  redactProviderSecrets(body, input);
  return { status: response.status, body };
}

export async function providerBinary(input: Parameters<typeof providerRequest>[0]) {
  const response = await providerRequest({ ...input, timeoutMs: input.timeoutMs ?? 30_000 });
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > ATTACHMENT_MAX_BYTES) {
    throw new ProviderRequestError("Вложение больше 100 МБ", 413);
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > ATTACHMENT_MAX_BYTES) throw new ProviderRequestError("Вложение больше 100 МБ", 413);
  return {
    bytes: new Uint8Array(buffer),
    mimeType: response.headers.get("content-type")?.split(";")[0] || "application/octet-stream",
    fileName: response.headers.get("content-disposition")?.match(/filename="?([^";]+)"?/)?.[1],
  };
}

export function splitProviderText(text: string, limit: number) {
  if (text.length <= limit) return [text];
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    const splitAt = Math.max(window.lastIndexOf("\n"), window.lastIndexOf(" "));
    const length = splitAt >= Math.floor(limit * 0.65) ? splitAt : limit;
    chunks.push(rest.slice(0, length));
    rest = rest.slice(length).replace(/^[ \n]/, "");
  }
  if (rest) chunks.push(rest);
  return chunks;
}
