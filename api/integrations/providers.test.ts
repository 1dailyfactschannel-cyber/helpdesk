import { describe, expect, it, vi } from "vitest";
import { createMaxAdapter } from "./max";
import { providerJson, splitProviderText } from "./providerHttp";
import { createTelegramAdapter } from "./telegram";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function asFetch(mock: ReturnType<typeof vi.fn>) {
  return mock as unknown as typeof fetch;
}

function requestBody(call: unknown[]) {
  return JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>;
}

describe("Telegram provider adapter", () => {
  it("checks the bot profile and manages the signed webhook", async () => {
    const mock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, result: { id: 42, first_name: "Support", username: "support_bot" } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, result: true }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, result: { url: "https://help.example.com/api/channels/webhook/1" } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, result: true }));
    const adapter = createTelegramAdapter(asFetch(mock));
    const token = "42:fake_token_for_contract_tests";

    await expect(adapter.getProfile(token)).resolves.toEqual({
      id: "42",
      name: "Support",
      username: "support_bot",
    });
    await adapter.registerWebhook(token, "https://help.example.com/api/channels/webhook/1", "chs_test_secret");
    await expect(adapter.getSubscription(token)).resolves.toEqual({
      registered: true,
      url: "https://help.example.com/api/channels/webhook/1",
    });
    await adapter.unregisterWebhook(token, "https://help.example.com/api/channels/webhook/1");

    expect(String(mock.mock.calls[0][0])).toBe(`https://api.telegram.org/bot${token}/getMe`);
    expect((mock.mock.calls[0][1] as RequestInit).redirect).toBe("manual");
    expect(String(mock.mock.calls[1][0])).toContain("/setWebhook");
    expect(requestBody(mock.mock.calls[1])).toEqual({
      url: "https://help.example.com/api/channels/webhook/1",
      secret_token: "chs_test_secret",
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: false,
      max_connections: 40,
    });
    expect(requestBody(mock.mock.calls[3])).toEqual({ drop_pending_updates: false });
  });

  it("sends long messages in valid chunks and returns provider ids", async () => {
    const mock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, result: { message_id: 101 } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, result: { message_id: 102 } }));
    const adapter = createTelegramAdapter(asFetch(mock));

    const result = await adapter.sendMessage("42:fake_token_for_contract_tests", {
      chatId: "123456",
      userId: "123456",
      text: "А".repeat(4097),
    });

    expect(result).toEqual({ providerMessageId: "101,102", responseStatus: 200 });
    expect(mock).toHaveBeenCalledTimes(2);
    const chunks = mock.mock.calls.map((call) => requestBody(call));
    expect(chunks.map((chunk) => String(chunk.text).length)).toEqual([4096, 1]);
    expect(chunks.every((chunk) => chunk.chat_id === "123456")).toBe(true);
    expect(chunks.every((chunk) => chunk.disable_web_page_preview === true)).toBe(true);
  });

  it("preserves retry_after and classifies provider failures", async () => {
    const mock = vi.fn().mockResolvedValue(jsonResponse({
      ok: false,
      description: "Too Many Requests",
      parameters: { retry_after: 7 },
    }, 429));
    const adapter = createTelegramAdapter(asFetch(mock));

    await expect(adapter.getProfile("42:fake_token_for_contract_tests")).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: 7,
      retryable: true,
    });
  });
});

describe("MAX provider adapter", () => {
  it("uses the MAX authorization header and subscription contract", async () => {
    const mock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ user_id: 77, first_name: "Support", username: "support_max" }))
      .mockResolvedValueOnce(jsonResponse({ success: true }))
      .mockResolvedValueOnce(jsonResponse({ subscriptions: [{ url: "https://other.example.com/hook" }, { url: "https://help.example.com/api/channels/webhook/2" }] }))
      .mockResolvedValueOnce(jsonResponse({ success: true }));
    const adapter = createMaxAdapter(asFetch(mock));
    const callback = "https://help.example.com/api/channels/webhook/2";

    await expect(adapter.getProfile("max_fake_token")).resolves.toEqual({
      id: "77",
      name: "Support",
      username: "support_max",
    });
    await adapter.registerWebhook("max_fake_token", callback, "chs_max_secret");
    await expect(adapter.getSubscription("max_fake_token", callback)).resolves.toEqual({ registered: true, url: callback });
    await adapter.unregisterWebhook("max_fake_token", callback);

    expect(String(mock.mock.calls[0][0])).toBe("https://platform-api2.max.ru/me");
    for (const call of mock.mock.calls) {
      expect((call[1] as RequestInit).headers).toMatchObject({ Authorization: "max_fake_token" });
    }
    expect(requestBody(mock.mock.calls[1])).toEqual({
      url: callback,
      update_types: ["message_created", "message_callback"],
      secret: "chs_max_secret",
    });
    expect(String(mock.mock.calls[3][0])).toBe(`https://platform-api2.max.ru/subscriptions?url=${encodeURIComponent(callback)}`);
    expect((mock.mock.calls[3][1] as RequestInit).method).toBe("DELETE");
  });

  it("addresses direct users and chats with the correct MAX query parameter", async () => {
    const mock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ message: { body: { mid: "mid.direct" } } }))
      .mockResolvedValueOnce(jsonResponse({ message: { message: { mid: "mid.chat" } } }));
    const adapter = createMaxAdapter(asFetch(mock));

    await expect(adapter.sendMessage("max_fake_token", {
      chatId: "user:987654",
      userId: "987654",
      text: "Ответ оператора",
    })).resolves.toEqual({ providerMessageId: "mid.direct", responseStatus: 200 });
    await expect(adapter.sendMessage("max_fake_token", {
      chatId: "-12345",
      userId: "987654",
      text: "Ответ в чат",
    })).resolves.toEqual({ providerMessageId: "mid.chat", responseStatus: 200 });

    expect(String(mock.mock.calls[0][0])).toContain("/messages?user_id=987654");
    expect(String(mock.mock.calls[1][0])).toContain("/messages?chat_id=-12345");
    expect(requestBody(mock.mock.calls[0])).toEqual({ text: "Ответ оператора" });
  });

  it("splits messages at the MAX limit and marks permanent errors non-retryable", async () => {
    const sendMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ message: { body: { mid: "mid.1" } } }))
      .mockResolvedValueOnce(jsonResponse({ message: { body: { mid: "mid.2" } } }));
    const adapter = createMaxAdapter(asFetch(sendMock));
    const result = await adapter.sendMessage("max_fake_token", {
      chatId: "chat-long",
      userId: "987654",
      text: "Б".repeat(4001),
    });
    expect(result.providerMessageId).toBe("mid.1,mid.2");
    expect(sendMock.mock.calls.map((call) => String(requestBody(call).text).length)).toEqual([4000, 1]);

    const errorMock = vi.fn().mockResolvedValue(jsonResponse({ message: "Invalid recipient" }, 400));
    await expect(createMaxAdapter(asFetch(errorMock)).getProfile("max_fake_token")).rejects.toMatchObject({
      status: 400,
      retryable: false,
    });
  });
});

describe("provider HTTP boundary", () => {
  it("does not expose network details or credentials in errors", async () => {
    const mock = vi.fn().mockRejectedValue(new Error("secret network stack max_fake_token"));
    await expect(providerJson({
      url: "https://platform-api2.max.ru/me",
      provider: "MAX",
      fetchImpl: asFetch(mock),
    })).rejects.toMatchObject({
      status: null,
      retryable: true,
      message: "MAX API недоступен. Проверьте сеть и доверенный корневой сертификат Минцифры на сервере",
    });
  });

  it("redacts bot tokens even when a provider echoes them in an error", async () => {
    const token = "42:fake_token_for_contract_tests";
    const mock = vi.fn().mockResolvedValue(jsonResponse({ description: `Rejected ${token}` }, 400));
    const promise = providerJson({
      url: `https://api.telegram.org/bot${token}/getMe`,
      provider: "Telegram",
      fetchImpl: asFetch(mock),
    });
    await expect(promise).rejects.toMatchObject({ message: "Rejected [скрыто]" });
    await expect(promise).rejects.not.toThrow(token);
  });

  it("splits without dropping non-whitespace content", () => {
    const source = "Ж".repeat(9000);
    const chunks = splitProviderText(source, 4000);
    expect(chunks.map((chunk) => chunk.length)).toEqual([4000, 4000, 1000]);
    expect(chunks.join("")).toBe(source);
    expect(splitProviderText("короткий текст", 4000)).toEqual(["короткий текст"]);
  });
});


describe("provider callback keyboards", () => {
  it("places Telegram buttons only on the last text chunk", async () => {
    const mock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, result: { message_id: 201 } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, result: { message_id: 202 } }));
    const adapter = createTelegramAdapter(asFetch(mock));
    await adapter.sendMessage("42:fake_token_for_contract_tests", {
      chatId: "buttons-chat",
      userId: "123456",
      text: "А".repeat(4097),
      buttons: [{ id: "b:9:e-tech", label: "Техническая проблема" }],
    });
    const bodies = mock.mock.calls.map((call) => requestBody(call));
    expect(bodies[0].reply_markup).toBeUndefined();
    expect(bodies[1].reply_markup).toEqual({
      inline_keyboard: [[{ text: "Техническая проблема", callback_data: "b:9:e-tech" }]],
    });
  });

  it("uses the MAX inline_keyboard attachment contract", async () => {
    const mock = vi.fn().mockResolvedValue(jsonResponse({ message: { body: { mid: "mid.buttons" } } }));
    const adapter = createMaxAdapter(asFetch(mock));
    await adapter.sendMessage("max_fake_token", {
      chatId: "user:987654",
      userId: "987654",
      text: "Выберите тему",
      buttons: [{ id: "b:9:e-operator", label: "Нужен оператор" }],
    });
    expect(requestBody(mock.mock.calls[0])).toEqual({
      text: "Выберите тему",
      attachments: [{
        type: "inline_keyboard",
        payload: { buttons: [[{ type: "callback", text: "Нужен оператор", payload: "b:9:e-operator" }]] },
      }],
    });
  });
});


describe("provider media contracts", () => {
  const attachment = {
    id: 1,
    ticketId: 10,
    messageId: 20,
    name: "report.txt",
    mimeType: "text/plain",
    size: 5,
    kind: "document" as const,
    status: "ready" as const,
    error: null,
    createdAt: new Date().toISOString(),
  };

  it("downloads Telegram bytes and uploads a document as multipart", async () => {
    const mock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, result: { file_path: "documents/report.txt" } }))
      .mockResolvedValueOnce(new Response("hello", { headers: { "Content-Type": "text/plain" } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, result: { message_id: 301 } }));
    const adapter = createTelegramAdapter(asFetch(mock));
    const downloaded = await adapter.downloadAttachment("42:fake_token_for_contract_tests", {
      kind: "document", providerFileId: "telegram-file-id", fileName: "report.txt",
    });
    expect(new TextDecoder().decode(downloaded.bytes)).toBe("hello");
    const sent = await adapter.sendAttachment("42:fake_token_for_contract_tests", {
      chatId: "media-chat", userId: "123", attachment, bytes: new TextEncoder().encode("hello"), caption: "Отчёт",
    });
    expect(sent.providerMessageId).toBe("301");
    expect(String(mock.mock.calls[2][0])).toContain("/sendDocument");
    const form = (mock.mock.calls[2][1] as RequestInit).body as FormData;
    expect(form.get("chat_id")).toBe("media-chat");
    expect(form.get("caption")).toBe("Отчёт");
    expect(form.get("document")).toBeInstanceOf(File);
  });

  it("uses the two-stage MAX upload and retries a not-ready attachment", async () => {
    const uploadUrl = "https://platform-api2.max.ru/upload/test";
    const mock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ url: uploadUrl }))
      .mockResolvedValueOnce(jsonResponse({ token: "uploaded-file-token" }))
      .mockResolvedValueOnce(jsonResponse({ message: { body: { mid: "mid.file" } } }));
    const adapter = createMaxAdapter(asFetch(mock));
    const sent = await adapter.sendAttachment("max_fake_token", {
      chatId: "user:987654", userId: "987654", attachment, bytes: new TextEncoder().encode("hello"),
    });
    expect(sent.providerMessageId).toBe("mid.file");
    expect(requestBody(mock.mock.calls[2])).toEqual({
      attachments: [{ type: "file", payload: { token: "uploaded-file-token" } }],
    });
    expect(((mock.mock.calls[1][1] as RequestInit).body as FormData).get("data")).toBeInstanceOf(File);

    const delayed = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ url: uploadUrl, token: "pending-token" }))
      .mockResolvedValueOnce(jsonResponse({ token: "pending-token" }))
      .mockResolvedValueOnce(jsonResponse({ code: "attachment.not.ready", message: "not ready" }, 400));
    await expect(createMaxAdapter(asFetch(delayed)).sendAttachment("max_fake_token", {
      chatId: "max-delayed-chat", userId: "987654", attachment, bytes: new TextEncoder().encode("hello"),
    })).rejects.toMatchObject({ status: 503, retryAfterSeconds: 5, retryable: true });
  });
});
