import { describe, expect, it } from "vitest";
import { normalizeChannelEvent } from "./normalizers";

const telegramPayload = {
  update_id: 900100,
  message: {
    message_id: 77,
    from: { id: 123456, is_bot: false, first_name: "Анна", last_name: "Смирнова", username: "anna" },
    chat: { id: 123456, type: "private" },
    date: 1_800_000_000,
    text: "Не приходит письмо с паролем",
  },
};

const maxPayload = {
  update_type: "message_created",
  timestamp: 1_800_000_000_000,
  message: {
    sender: { user_id: 987654, first_name: "Иван", last_name: "Петров", username: "ivan", is_bot: false },
    recipient: { chat_id: null, chat_type: "dialog", user_id: 987654 },
    message: { mid: "mid.01JABC", seq: 4, text: "Нужна помощь с заказом", attachments: [] },
  },
};

describe("channel provider normalization", () => {
  it("normalizes Telegram message and stable external ids", () => {
    const result = normalizeChannelEvent("Telegram", telegramPayload);
    expect(result.externalEventId).toBe("900100");
    expect(result.message).toMatchObject({
      externalMessageId: "77",
      externalUserId: "123456",
      externalChatId: "123456",
      displayName: "Анна Смирнова",
      handle: "@anna",
      text: "Не приходит письмо с паролем",
    });
    expect(normalizeChannelEvent("Telegram", telegramPayload).externalEventId).toBe(result.externalEventId);
  });

  it("normalizes MAX dialog and direct-user outbound target", () => {
    const result = normalizeChannelEvent("MAX", maxPayload);
    expect(result.externalEventId).toBe("mid.01JABC");
    expect(result.updateType).toBe("message_created");
    expect(result.message).toMatchObject({
      externalMessageId: "mid.01JABC",
      externalUserId: "987654",
      externalChatId: "user:987654",
      displayName: "Иван Петров",
      text: "Нужна помощь с заказом",
    });
  });

  it("keeps attachment metadata separately and provides timeline text", () => {
    const result = normalizeChannelEvent("Telegram", {
      update_id: 900101,
      message: {
        ...telegramPayload.message,
        text: undefined,
        document: { file_name: "screen.png" },
      },
    });
    expect(result.message?.text).toBe("[screen.png]");
    expect(result.message?.attachmentName).toBe("screen.png");
    expect(result.message?.metadata.attachmentTypes).toEqual(["document"]);
  });

  it("ignores bot messages and unsupported update types", () => {
    const bot = normalizeChannelEvent("Telegram", {
      update_id: 900102,
      message: { ...telegramPayload.message, from: { ...telegramPayload.message.from, is_bot: true } },
    });
    expect(bot.message).toBeNull();
    expect(bot.ignoreReason).toContain("бота");

    const other = normalizeChannelEvent("MAX", { update_type: "bot_started", timestamp: 42 });
    expect(other.message).toBeNull();
    expect(other.externalEventId).toBe("bot_started:42");
  });

  it("rejects malformed provider payloads", () => {
    expect(() => normalizeChannelEvent("Telegram", { update_id: "wrong" })).toThrow("Некорректный payload Telegram");
    expect(() => normalizeChannelEvent("MAX", { update_type: "message_created", message: {} })).toThrow("Некорректный payload MAX");
  });
});


describe("channel callback normalization", () => {
  it("normalizes Telegram callback data without inventing a button label", () => {
    const result = normalizeChannelEvent("Telegram", {
      update_id: 900200,
      callback_query: {
        id: "callback-1",
        from: telegramPayload.message.from,
        message: { message_id: 78, chat: telegramPayload.message.chat, date: 1_800_000_001 },
        data: "b:12:e-tech",
      },
    });
    expect(result.message).toMatchObject({
      kind: "button",
      callbackData: "b:12:e-tech",
      externalChatId: "123456",
      externalMessageId: "callback:callback-1",
      text: "Выбор кнопки",
    });
  });

  it("normalizes MAX message_callback payload and sender", () => {
    const result = normalizeChannelEvent("MAX", {
      update_type: "message_callback",
      timestamp: 1_800_000_000_000,
      callback: {
        callback_id: "callback-max-1",
        payload: "b:13:e-operator",
        timestamp: 1_800_000_000_001,
        user: maxPayload.message.sender,
      },
      message: { recipient: maxPayload.message.recipient },
    });
    expect(result.externalEventId).toBe("callback-max-1");
    expect(result.message).toMatchObject({
      kind: "button",
      callbackData: "b:13:e-operator",
      externalChatId: "user:987654",
      text: "Выбор кнопки",
    });
  });
});
