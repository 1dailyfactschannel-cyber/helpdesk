import { describe, expect, it } from "vitest";
import { defaultWorkMode, normalizeWorkModeTransition } from "./ticketWorkflow";

describe("ticket workflow", () => {
  it("routes messenger conversations to the live chat feed by default", () => {
    expect(defaultWorkMode("Telegram")).toBe("chat");
    expect(defaultWorkMode("MAX")).toBe("chat");
    expect(defaultWorkMode("Email")).toBe("ticket");
    expect(defaultWorkMode("Телефония")).toBe("ticket");
    expect(defaultWorkMode("Форма")).toBe("ticket");
  });

  it("resumes a development wait when the ticket returns to quick chat", () => {
    expect(normalizeWorkModeTransition(
      { workMode: "ticket", status: "Ожидает разработки" },
      { workMode: "chat" },
    )).toEqual({ workMode: "chat", status: "В работе" });
  });

  it("keeps an explicitly selected status and other transitions unchanged", () => {
    expect(normalizeWorkModeTransition(
      { workMode: "ticket", status: "Ожидает разработки" },
      { workMode: "chat", status: "Ожидает клиента" },
    )).toEqual({ workMode: "chat", status: "Ожидает клиента" });
    expect(normalizeWorkModeTransition(
      { workMode: "chat", status: "В работе" },
      { workMode: "ticket" },
    )).toEqual({ workMode: "ticket" });
  });
});
