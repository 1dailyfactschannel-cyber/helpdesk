import { describe, expect, it } from "vitest";
import type { ReportSpec } from "@contracts/reports";
import { applyReportFilters, runReport, utcWeekKey, type ReportFact } from "./reports";

const NOW = new Date("2026-12-13T12:00:00Z");

function fact(patch: Partial<ReportFact>): ReportFact {
  return {
    id: 1,
    createdAt: new Date("2026-12-10T10:00:00Z"),
    channel: "Telegram",
    status: "В работе",
    priority: "Средний",
    workMode: "ticket",
    unread: 0,
    firstResponseAt: null,
    firstResponseDueAt: new Date("2026-12-10T11:00:00Z"),
    resolutionDueAt: new Date("2026-12-11T10:00:00Z"),
    resolvedAt: null,
    archived: false,
    department: "Поддержка",
    team: "Первая линия",
    agent: "Алексей Морозов",
    clientGroup: null,
    labels: [],
    tags: [],
    messages: 2,
    ...patch,
  };
}

function spec(patch: Partial<ReportSpec>): ReportSpec {
  return {
    period: { from: "2026-12-01", to: "2026-12-13" },
    metrics: ["tickets"],
    groupBy: null,
    filters: [],
    ...patch,
  };
}

describe("runReport", () => {
  it("считает базовые счётчики в totals без группировки", () => {
    const facts = [
      fact({ id: 1, resolvedAt: new Date("2026-12-11T10:00:00Z") }),
      fact({ id: 2 }),
      fact({ id: 3, unread: 4, messages: 7 }),
    ];
    const result = runReport(facts, spec({ metrics: ["tickets", "resolved", "openTickets", "messages", "unread"] }), NOW);
    expect(result.rows).toEqual([]);
    expect(result.totals).toEqual({ tickets: 3, resolved: 1, openTickets: 2, messages: 11, unread: 4 });
    expect(result.factCount).toBe(3);
  });

  it("считает долю решённых и null для пустой выборки", () => {
    const facts = [fact({ id: 1, resolvedAt: new Date("2026-12-11T10:00:00Z") }), fact({ id: 2 })];
    const result = runReport(facts, spec({ metrics: ["resolutionRate"] }), NOW);
    expect(result.totals.resolutionRate).toBeCloseTo(50);
    const empty = runReport([], spec({ metrics: ["resolutionRate", "avgFirstResponseMin"] }), NOW);
    expect(empty.totals.resolutionRate).toBeNull();
    expect(empty.totals.avgFirstResponseMin).toBeNull();
  });

  it("считает среднее время первого ответа и решения в минутах", () => {
    const facts = [
      fact({
        id: 1,
        createdAt: new Date("2026-12-10T10:00:00Z"),
        firstResponseAt: new Date("2026-12-10T10:30:00Z"),
        resolvedAt: new Date("2026-12-10T12:00:00Z"),
      }),
      fact({
        id: 2,
        createdAt: new Date("2026-12-10T10:00:00Z"),
        firstResponseAt: new Date("2026-12-10T11:00:00Z"),
      }),
    ];
    const result = runReport(facts, spec({ metrics: ["avgFirstResponseMin", "avgResolutionMin"] }), NOW);
    expect(result.totals.avgFirstResponseMin).toBeCloseTo(45);
    expect(result.totals.avgResolutionMin).toBeCloseTo(120);
  });

  it("учитывает просроченные без ответа как нарушение SLA первого ответа", () => {
    const facts = [
      fact({ id: 1, firstResponseAt: new Date("2026-12-10T10:30:00Z") }), // в срок
      fact({ id: 2, firstResponseAt: new Date("2026-12-10T12:00:00Z") }), // позже deadline 11:00
      fact({ id: 3, firstResponseDueAt: new Date("2026-12-12T10:00:00Z") }), // просрочен, ответа нет
      fact({ id: 4, firstResponseDueAt: new Date("2026-12-14T10:00:00Z") }), // срок не наступил — вне выборки
    ];
    const result = runReport(facts, spec({ metrics: ["slaFirstResponse"] }), NOW);
    expect(result.totals.slaFirstResponse).toBeCloseTo((1 / 3) * 100);
  });

  it("учитывает просроченные без решения как нарушение SLA решения", () => {
    const facts = [
      fact({ id: 1, resolvedAt: new Date("2026-12-10T12:00:00Z") }), // в срок
      fact({ id: 2, resolutionDueAt: new Date("2026-12-12T10:00:00Z") }), // просрочен
      fact({ id: 3, resolutionDueAt: new Date("2026-12-20T10:00:00Z") }), // срок не наступил
    ];
    const result = runReport(facts, spec({ metrics: ["slaResolution"] }), NOW);
    expect(result.totals.slaResolution).toBeCloseTo(50);
  });

  it("исключает противоречивые длительности (событие раньше создания) из средних", () => {
    const facts = [
      fact({
        id: 1,
        createdAt: new Date("2026-12-10T10:00:00Z"),
        firstResponseAt: new Date("2026-12-10T09:00:00Z"), // раньше создания
        resolvedAt: new Date("2026-12-10T09:30:00Z"), // раньше создания
      }),
      fact({
        id: 2,
        createdAt: new Date("2026-12-10T10:00:00Z"),
        firstResponseAt: new Date("2026-12-10T10:30:00Z"),
        resolvedAt: new Date("2026-12-10T11:00:00Z"),
      }),
    ];
    const result = runReport(facts, spec({ metrics: ["avgFirstResponseMin", "avgResolutionMin"] }), NOW);
    expect(result.totals.avgFirstResponseMin).toBeCloseTo(30);
    expect(result.totals.avgResolutionMin).toBeCloseTo(60);
    const onlyBad = runReport([facts[0]], spec({ metrics: ["avgFirstResponseMin"] }), NOW);
    expect(onlyBad.totals.avgFirstResponseMin).toBeNull();
  });

  it("группирует по дню с сортировкой по возрастанию и русской подписью", () => {
    const facts = [
      fact({ id: 1, createdAt: new Date("2026-12-12T09:00:00Z") }),
      fact({ id: 2, createdAt: new Date("2026-12-10T09:00:00Z") }),
      fact({ id: 3, createdAt: new Date("2026-12-10T18:00:00Z") }),
    ];
    const result = runReport(facts, spec({ groupBy: "day" }), NOW);
    expect(result.rows.map((row) => row.key)).toEqual(["2026-12-10", "2026-12-12"]);
    expect(result.rows[0]).toMatchObject({ label: "10 декабря", values: { tickets: 2 } });
  });

  it("группирует по ISO-неделе от понедельника", () => {
    expect(utcWeekKey(new Date("2026-12-13T12:00:00Z"))).toBe("2026-12-07"); // воскресенье
    expect(utcWeekKey(new Date("2026-12-07T00:00:00Z"))).toBe("2026-12-07"); // понедельник
    const facts = [
      fact({ id: 1, createdAt: new Date("2026-12-08T09:00:00Z") }),
      fact({ id: 2, createdAt: new Date("2026-12-13T09:00:00Z") }),
      fact({ id: 3, createdAt: new Date("2026-11-30T09:00:00Z") }),
    ];
    const result = runReport(facts, spec({ groupBy: "week" }), NOW);
    expect(result.rows.map((row) => row.key)).toEqual(["2026-11-30", "2026-12-07"]);
    expect(result.rows[1].label).toBe("7 декабря — 13 декабря");
    expect(result.rows[1].values.tickets).toBe(2);
  });

  it("группирует по месяцу с именительной подписью", () => {
    const facts = [fact({ id: 1, createdAt: new Date("2026-11-14T09:00:00Z") })];
    const result = runReport(facts, spec({ groupBy: "month" }), NOW);
    expect(result.rows[0]).toMatchObject({ key: "2026-11", label: "Ноябрь 2026" });
  });

  it("сортирует enum-группы по убыванию первой метрики и переводит workMode", () => {
    const facts = [
      fact({ id: 1, workMode: "chat" }),
      fact({ id: 2, workMode: "ticket" }),
      fact({ id: 3, workMode: "ticket" }),
    ];
    const result = runReport(facts, spec({ groupBy: "workMode" }), NOW);
    expect(result.rows.map((row) => row.label)).toEqual(["Длинные заявки", "Быстрые чаты"]);
    expect(result.rows[0].values.tickets).toBe(2);
  });

  it("разворачивает метки и теги: заявка попадает в каждую группу, пустые — в «без»", () => {
    const facts = [
      fact({ id: 1, labels: ["VIP", "Срочно"], tags: [] }),
      fact({ id: 2, labels: ["VIP"] }),
    ];
    const byLabel = runReport(facts, spec({ groupBy: "label" }), NOW);
    expect(byLabel.rows.find((row) => row.key === "VIP")?.values.tickets).toBe(2);
    expect(byLabel.rows.find((row) => row.key === "Срочно")?.values.tickets).toBe(1);
    const byTag = runReport(facts, spec({ groupBy: "tag" }), NOW);
    expect(byTag.rows).toHaveLength(1);
    expect(byTag.rows[0]).toMatchObject({ label: "Без тегов", values: { tickets: 2 } });
    expect(byLabel.factCount).toBe(2);
  });

  it("подставляет «Не назначен» и «Без группы» для пустых org-значений", () => {
    const facts = [fact({ id: 1, agent: null, clientGroup: null })];
    const byAgent = runReport(facts, spec({ groupBy: "agent" }), NOW);
    expect(byAgent.rows[0].label).toBe("Не назначен");
    const byGroup = runReport(facts, spec({ groupBy: "clientGroup" }), NOW);
    expect(byGroup.rows[0].label).toBe("Без группы");
  });

  it("группирует и фильтрует по архивности с русскими подписями", () => {
    const facts = [
      fact({ id: 1, archived: true }),
      fact({ id: 2, archived: false }),
      fact({ id: 3, archived: false }),
    ];
    const grouped = runReport(facts, spec({ groupBy: "archived" }), NOW);
    expect(grouped.rows.map((row) => [row.key, row.label, row.values.tickets]))
      .toEqual([["active", "Активные", 2], ["archived", "Архивные", 1]]);
    const filtered = runReport(facts, spec({ filters: [{ dimension: "archived", values: ["archived"] }] }), NOW);
    expect(filtered.factCount).toBe(1);
  });

  it("фильтрует по скалярным и multi-измерениям (AND между фильтрами, OR внутри)", () => {
    const facts = [
      fact({ id: 1, channel: "Telegram", priority: "Высокий", tags: ["Оплата"] }),
      fact({ id: 2, channel: "MAX", priority: "Высокий", tags: ["Доставка"] }),
      fact({ id: 3, channel: "Telegram", priority: "Низкий", tags: ["Оплата", "Заказ"] }),
    ];
    const result = runReport(facts, spec({
      filters: [
        { dimension: "channel", values: ["Telegram", "MAX"] },
        { dimension: "priority", values: ["Высокий"] },
        { dimension: "tag", values: ["Оплата"] },
      ],
    }), NOW);
    expect(result.factCount).toBe(1);
    expect(result.totals.tickets).toBe(1);
  });

  it("игнорирует фильтр с пустым списком значений", () => {
    const facts = [fact({ id: 1 }), fact({ id: 2, channel: "Email" })];
    const filtered = applyReportFilters(facts, [{ dimension: "channel", values: [] }]);
    expect(filtered).toHaveLength(2);
  });

  it("«Без значения» всегда в конце сортировки по метрике", () => {
    const facts = [
      fact({ id: 1, agent: null }),
      fact({ id: 2, agent: "Мария Крылова" }),
      fact({ id: 3, agent: "Мария Крылова" }),
    ];
    const result = runReport(facts, spec({ groupBy: "agent" }), NOW);
    expect(result.rows.map((row) => row.label)).toEqual(["Мария Крылова", "Не назначен"]);
  });
});
