import { describe, expect, it } from "vitest";
import {
  countActiveCriteria,
  isCriteriaEmpty,
  matchesFolderCriteria,
  normalizeFolderCriteria,
  validateFolder,
} from "./folders";
import { EMPTY_FOLDER_CRITERIA } from "@contracts/folders";
import type { FolderTicketView } from "./folders";

const ticket: FolderTicketView = {
  contactId: 10,
  channel: "Telegram",
  status: "В работе",
  priority: "Высокий",
  assignee: "Алексей Морозов",
  tags: ["VIP", "Оплата"],
  unread: 2,
  slaMinutes: 15,
};

const criteria = (patch: Partial<ReturnType<typeof normalizeFolderCriteria>>) => ({ ...EMPTY_FOLDER_CRITERIA, ...patch });

describe("normalizeFolderCriteria", () => {
  it("отбрасывает неизвестные каналы и дедуплицирует", () => {
    const result = normalizeFolderCriteria({ channels: ["Telegram", "ICQ", "Telegram"] });
    expect(result.channels).toEqual(["Telegram"]);
  });

  it("фильтрует невалидные clientIds", () => {
    const result = normalizeFolderCriteria({ clientIds: [5, -1, 2.5, "7" as never, 5] });
    expect(result.clientIds).toEqual([5]);
  });

  it("мусор вместо объекта → пустые критерии", () => {
    expect(normalizeFolderCriteria(null)).toEqual(EMPTY_FOLDER_CRITERIA);
    expect(normalizeFolderCriteria("строка")).toEqual(EMPTY_FOLDER_CRITERIA);
  });

  it("флаги приводятся к boolean", () => {
    const result = normalizeFolderCriteria({ unreadOnly: 1, slaRiskOnly: true });
    expect(result.unreadOnly).toBe(false);
    expect(result.slaRiskOnly).toBe(true);
  });
});

describe("isCriteriaEmpty / validateFolder", () => {
  it("пустые критерии не дают создать папку", () => {
    expect(isCriteriaEmpty(EMPTY_FOLDER_CRITERIA)).toBe(true);
    expect(validateFolder(EMPTY_FOLDER_CRITERIA)).not.toBeNull();
  });

  it("одно условие достаточно", () => {
    expect(validateFolder(criteria({ unreadOnly: true }))).toBeNull();
  });
});

describe("matchesFolderCriteria", () => {
  it("пустые критерии пропускают всё", () => {
    expect(matchesFolderCriteria(ticket, EMPTY_FOLDER_CRITERIA)).toBe(true);
  });

  it("конкретные клиенты: только перечисленные contactId", () => {
    expect(matchesFolderCriteria(ticket, criteria({ clientIds: [10, 11] }))).toBe(true);
    expect(matchesFolderCriteria(ticket, criteria({ clientIds: [11] }))).toBe(false);
  });

  it("условия объединяются по И", () => {
    const both = criteria({ channels: ["Telegram"], priorities: ["Высокий"] });
    expect(matchesFolderCriteria(ticket, both)).toBe(true);
    expect(matchesFolderCriteria(ticket, criteria({ channels: ["Telegram"], priorities: ["Низкий"] }))).toBe(false);
  });

  it("теги — любой из перечисленных", () => {
    expect(matchesFolderCriteria(ticket, criteria({ tags: ["Нет такого", "VIP"] }))).toBe(true);
    expect(matchesFolderCriteria(ticket, criteria({ tags: ["Нет такого"] }))).toBe(false);
  });

  it("unreadOnly и slaRiskOnly", () => {
    expect(matchesFolderCriteria(ticket, criteria({ unreadOnly: true }))).toBe(true);
    expect(matchesFolderCriteria({ ...ticket, unread: 0 }, criteria({ unreadOnly: true }))).toBe(false);
    expect(matchesFolderCriteria(ticket, criteria({ slaRiskOnly: true }))).toBe(true);
    expect(matchesFolderCriteria({ ...ticket, slaMinutes: 300 }, criteria({ slaRiskOnly: true }))).toBe(false);
    expect(matchesFolderCriteria({ ...ticket, status: "Решена" }, criteria({ slaRiskOnly: true }))).toBe(false);
  });
});

describe("countActiveCriteria", () => {
  it("считает каждое значение и флаг", () => {
    expect(countActiveCriteria(EMPTY_FOLDER_CRITERIA)).toBe(0);
    expect(countActiveCriteria(criteria({ channels: ["Telegram", "MAX"], unreadOnly: true, clientIds: [1] }))).toBe(4);
  });
});
