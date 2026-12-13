import type { MessageKind, TicketEventType } from "@contracts/helpdesk";

export type TicketEventSource = "operator" | "api" | "channel" | "form";

export interface TicketEventDraft {
  type: TicketEventType;
  actor: string;
  text: string;
}

export const ACTIVITY_TEXT_LIMIT = 480;
const SNIPPET_LIMIT = 140;

/** Однострочный фрагмент сообщения для журнала: без переносов, с многоточием. */
export function messageSnippet(text: string, limit = SNIPPET_LIMIT): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= limit) return flat;
  return `${flat.slice(0, Math.max(1, limit - 1)).trimEnd()}…`;
}

/** Актор создания заявки по источнику. */
export function creationActor(source: TicketEventSource, channel: string): string {
  if (source === "api") return "REST API";
  if (source === "channel") return channel;
  if (source === "form") return "Форма";
  return "Алексей Морозов";
}

/** Текст системного сообщения и события создания — один для обоих, чтобы не расходились. */
export function creationText(source: TicketEventSource, channel: string, formName?: string): string {
  if (source === "api") return `Заявка создана через REST API · канал ${channel}`;
  if (source === "channel") return `Заявка создана из входящего сообщения ${channel}`;
  if (source === "form") return `Заявка создана через форму «${formName ?? "Форма"}»`;
  return `Заявка создана вручную · канал ${channel}`;
}

/** Событие журнала для нового сообщения переписки; системные сообщения не дублируем — их пишут свои сценарии. */
export function messageActivity(kind: MessageKind, author: string, text: string): TicketEventDraft | null {
  const snippet = messageSnippet(text);
  switch (kind) {
    case "client":
      return { type: "incoming", actor: author, text: `Входящее сообщение: ${snippet}` };
    case "operator":
      return { type: "outgoing", actor: author, text: `Ответ клиенту: ${snippet}` };
    case "bot":
      return { type: "outgoing", actor: author, text: `Ответ бота: ${snippet}` };
    case "note":
      return { type: "note", actor: author, text: `Внутренняя заметка: ${snippet}` };
    default:
      return null;
  }
}

export function statusChangeText(from: string, to: string, reason?: string): string {
  return `Статус: ${from} → ${to}${reason ? ` · ${reason}` : ""}`;
}

/** Ответ поставлен в очередь исходящей доставки мессенджера. */
export function deliveryQueuedText(provider: string): string {
  return `Ответ принят к отправке в ${provider}`;
}

export type DeliveryOutcome = "delivered" | "retrying" | "dead_letter";

/** Итог попытки доставки ответа в мессенджер. */
export function deliveryOutcomeText(input: {
  outcome: DeliveryOutcome;
  provider: string;
  attempt: number;
  maxAttempts: number;
  error?: string | null;
}): string {
  if (input.outcome === "delivered") return `Ответ доставлен в ${input.provider}`;
  const reason = input.error ? `: ${messageSnippet(input.error, 200)}` : "";
  if (input.outcome === "retrying") {
    return `Отправка в ${input.provider} не удалась (попытка ${input.attempt} из ${input.maxAttempts}), запланирован повтор${reason}`;
  }
  return `Не удалось доставить ответ в ${input.provider}${reason}`;
}

export function deliveryRetryRequestedText(provider: string): string {
  return `Оператор запросил повторную отправку в ${provider}`;
}

export function callActivityText(outcome: "initiated" | "failed", destination: string, detail?: string): string {
  if (outcome === "initiated") return `Исходящий вызов принят FreePBX · клиент ${destination}`;
  return `Исходящий вызов клиенту ${destination} не запущен${detail ? `: ${messageSnippet(detail, 200)}` : ""}`;
}
