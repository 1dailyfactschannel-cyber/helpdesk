import { describe, expect, it } from "vitest";
import {
  callActivityText,
  creationActor,
  creationText,
  deliveryOutcomeText,
  deliveryQueuedText,
  deliveryRetryRequestedText,
  messageActivity,
  messageSnippet,
  statusChangeText,
} from "./ticketActivity";

describe("messageSnippet", () => {
  it("схлопывает переносы строк и лишние пробелы", () => {
    expect(messageSnippet("строка 1\n\nстрока   2")).toBe("строка 1 строка 2");
  });

  it("обрезает длинный текст с многоточием", () => {
    const result = messageSnippet("а".repeat(300));
    expect(result.length).toBeLessThanOrEqual(140);
    expect(result.endsWith("…")).toBe(true);
  });

  it("короткий текст возвращает без изменений", () => {
    expect(messageSnippet("короткий ответ")).toBe("короткий ответ");
  });
});

describe("creationText и creationActor", () => {
  it("оператор", () => {
    expect(creationText("operator", "Email")).toBe("Заявка создана вручную · канал Email");
    expect(creationActor("operator", "Email")).toBe("Алексей Морозов");
  });

  it("api", () => {
    expect(creationText("api", "Telegram")).toBe("Заявка создана через REST API · канал Telegram");
    expect(creationActor("api", "Telegram")).toBe("REST API");
  });

  it("канал", () => {
    expect(creationText("channel", "MAX")).toBe("Заявка создана из входящего сообщения MAX");
    expect(creationActor("channel", "MAX")).toBe("MAX");
  });

  it("форма с именем и без", () => {
    expect(creationText("form", "Форма", "Обращение в поддержку")).toBe("Заявка создана через форму «Обращение в поддержку»");
    expect(creationText("form", "Форма")).toBe("Заявка создана через форму «Форма»");
    expect(creationActor("form", "Форма")).toBe("Форма");
  });
});

describe("messageActivity", () => {
  it("клиентское сообщение → входящее", () => {
    expect(messageActivity("client", "Иван", "помогите")).toEqual({
      type: "incoming",
      actor: "Иван",
      text: "Входящее сообщение: помогите",
    });
  });

  it("ответ оператора → исходящее", () => {
    expect(messageActivity("operator", "Алексей Морозов", "проверяю")).toEqual({
      type: "outgoing",
      actor: "Алексей Морозов",
      text: "Ответ клиенту: проверяю",
    });
  });

  it("бот → исходящее с пометкой бота", () => {
    expect(messageActivity("bot", "Бот · Приветствие", "здравствуйте")?.type).toBe("outgoing");
    expect(messageActivity("bot", "Бот · Приветствие", "здравствуйте")?.text).toBe("Ответ бота: здравствуйте");
  });

  it("заметка → note", () => {
    expect(messageActivity("note", "Алексей Морозов", "контекст")?.type).toBe("note");
  });

  it("системное сообщение не дублируется в журнале", () => {
    expect(messageActivity("system", "Система", "Статус: …")).toBeNull();
  });
});

describe("statusChangeText", () => {
  it("с причиной и без", () => {
    expect(statusChangeText("Новая", "В работе")).toBe("Статус: Новая → В работе");
    expect(statusChangeText("Решена", "Новая", "новое сообщение клиента")).toBe("Статус: Решена → Новая · новое сообщение клиента");
  });
});

describe("delivery texts", () => {
  it("queued", () => {
    expect(deliveryQueuedText("Telegram")).toBe("Ответ принят к отправке в Telegram");
  });

  it("delivered", () => {
    expect(deliveryOutcomeText({ outcome: "delivered", provider: "MAX", attempt: 1, maxAttempts: 5 }))
      .toBe("Ответ доставлен в MAX");
  });

  it("retrying с причиной", () => {
    expect(deliveryOutcomeText({ outcome: "retrying", provider: "Telegram", attempt: 2, maxAttempts: 5, error: "timeout" }))
      .toBe("Отправка в Telegram не удалась (попытка 2 из 5), запланирован повтор: timeout");
  });

  it("dead_letter без причины", () => {
    expect(deliveryOutcomeText({ outcome: "dead_letter", provider: "MAX", attempt: 5, maxAttempts: 5 }))
      .toBe("Не удалось доставить ответ в MAX");
  });

  it("retry requested", () => {
    expect(deliveryRetryRequestedText("Telegram")).toBe("Оператор запросил повторную отправку в Telegram");
  });
});

describe("callActivityText", () => {
  it("успешный вызов", () => {
    expect(callActivityText("initiated", "+79001234567")).toBe("Исходящий вызов принят FreePBX · клиент +79001234567");
  });

  it("ошибка вызова с деталями", () => {
    expect(callActivityText("failed", "+79001234567", "AMI недоступен"))
      .toBe("Исходящий вызов клиенту +79001234567 не запущен: AMI недоступен");
  });
});
