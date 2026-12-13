import { describe, expect, it } from "vitest";
import { DEFAULT_BOT_GRAPH } from "@contracts/bots";
import type { BotGraph, BotRuntimeState } from "@contracts/bots";
import { initialBotState, interpolateBotText, runBot, validateBotGraph } from "./botRuntime";

function graph() {
  return structuredClone(DEFAULT_BOT_GRAPH);
}

function started() {
  return runBot(graph(), initialBotState({ contact: "Анна", ticketId: "248" }), { type: "start" });
}

describe("bot graph validation", () => {
  it("accepts the default reachable graph", () => {
    expect(validateBotGraph(graph())).toEqual([]);
  });

  it("reports duplicate triggers and invalid condition branches", () => {
    const value = graph();
    value.nodes.push({ id: "start-2", type: "trigger", title: "Лишний триггер", command: "start", x: 0, y: 0 });
    value.edges = value.edges.filter((edge) => edge.id !== "e-route-no");
    const issues = validateBotGraph(value).map((issue) => issue.message).join("\n");
    expect(issues).toContain("ровно один триггер");
    expect(issues).toContain("Команда должна иметь вид /start");
    expect(issues).toContain("по одной ветке");
  });

  it("reports nodes unreachable from the single trigger", () => {
    const value = graph();
    value.nodes.push({ id: "orphan", type: "handoff", title: "Недостижимый", text: "Стоп", x: 0, y: 0 });
    expect(validateBotGraph(value).map((issue) => issue.message).join("\n")).toContain("недостижим");
  });

  it("rejects self-links and duplicate edge ids", () => {
    const value = graph();
    value.edges.push({ id: "e-start", from: "welcome", to: "welcome" });
    const issues = validateBotGraph(value).map((issue) => issue.message).join("\n");
    expect(issues).toContain("Повторяющийся идентификатор связи");
    expect(issues).toContain("с самим собой");
  });
});

describe("bot runtime transitions", () => {
  it("starts with interpolated welcome and waits at the topic question", () => {
    const result = started();
    expect(result.state).toMatchObject({ currentNodeId: "topic", status: "waiting" });
    expect(result.effects).toHaveLength(2);
    expect(result.effects[0]).toMatchObject({ type: "message", text: "Здравствуйте, Анна! Я помогу передать вопрос в поддержку." });
    expect(result.effects[1]).toMatchObject({
      type: "message",
      buttons: [
        { id: "e-tech", label: "Техническая проблема" },
        { id: "e-billing", label: "Оплата и заказ" },
        { id: "e-operator", label: "Нужен оператор" },
      ],
    });
  });

  it("stores a button answer and takes the false condition branch", () => {
    const first = started();
    const result = runBot(graph(), first.state, { type: "button", edgeId: "e-tech", label: "Техническая проблема" });
    expect(result.state).toMatchObject({ currentNodeId: "details", status: "waiting" });
    expect(result.state.variables.topic).toBe("Техническая проблема");
    expect(result.steps.some((step) => step.detail === "Условие ложно")).toBe(true);
    expect(result.effects[0]).toMatchObject({ type: "message", text: "Опишите ситуацию одним сообщением. Оно попадёт в заявку #248." });
  });

  it("keeps waiting and repeats choices for a stale or invalid callback", () => {
    const first = started();
    const result = runBot(graph(), first.state, { type: "button", edgeId: "stale", label: "Устаревшая кнопка" });
    expect(result.state).toEqual(first.state);
    expect(result.state.variables.topic).toBeUndefined();
    expect(result.effects[0]).toMatchObject({ type: "message", text: "Выберите один из предложенных вариантов кнопкой." });
  });

  it("runs ticket configuration and handoff without creating a second trigger", () => {
    const first = started();
    const second = runBot(graph(), first.state, { type: "text", text: "Оплата и заказ" });
    const result = runBot(graph(), second.state, { type: "text", text: "Двойное списание" });
    expect(result.state.status).toBe("handoff");
    expect(result.state.variables.details).toBe("Двойное списание");
    expect(result.effects).toEqual(expect.arrayContaining([
      { type: "ticket", nodeId: "classify", priority: "Средний", note: "Тема: Оплата и заказ. Описание: Двойное списание" },
      expect.objectContaining({ type: "handoff", nodeId: "operator" }),
    ]));
    expect(result.effects.filter((effect) => effect.type === "ticket")).toHaveLength(1);
  });

  it("takes the direct operator branch", () => {
    const first = started();
    const result = runBot(graph(), first.state, { type: "button", edgeId: "e-operator", label: "Нужен оператор" });
    expect(result.state.status).toBe("handoff");
    expect(result.steps.some((step) => step.detail === "Условие истинно")).toBe(true);
    expect(result.effects.some((effect) => effect.type === "handoff")).toBe(true);
  });

  it("supports /operator immediately and /start as an explicit restart", () => {
    const first = started();
    const handedOff = runBot(graph(), first.state, { type: "command", text: "/operator" });
    expect(handedOff.state.status).toBe("handoff");
    expect(handedOff.effects[0]).toMatchObject({ type: "handoff" });
    const restarted = runBot(graph(), handedOff.state, { type: "command", text: "/start" });
    expect(restarted.state).toMatchObject({ currentNodeId: "topic", status: "waiting" });
    expect(restarted.effects).toHaveLength(2);
  });

  it("accepts free text when every choice leads to one target", () => {
    const first = started();
    const result = runBot(graph(), first.state, { type: "text", text: "Своя тема" });
    expect(result.state.variables.topic).toBe("Своя тема");
    expect(result.state.currentNodeId).toBe("details");
  });

  it("stops automatic loops at the deterministic step limit", () => {
    const value: BotGraph = {
      nodes: [
        { id: "start", type: "trigger", title: "Старт", command: "/start", x: 0, y: 0 },
        { id: "a", type: "message", title: "A", text: "A", x: 0, y: 0 },
        { id: "b", type: "message", title: "B", text: "B", x: 0, y: 0 },
      ],
      edges: [
        { id: "start-a", from: "start", to: "a" },
        { id: "a-b", from: "a", to: "b" },
        { id: "b-a", from: "b", to: "a" },
      ],
    };
    expect(validateBotGraph(value)).toEqual([]);
    expect(() => runBot(value, initialBotState(), { type: "start" })).toThrow("лимит автоматических шагов");
  });
});

describe("bot text interpolation", () => {
  it("fills known variables, clears unknown ones and caps text", () => {
    expect(interpolateBotText("{{ contact }} / {{unknown}}", { contact: "Иван" })).toBe("Иван / ");
    expect(interpolateBotText("А".repeat(20_100), {})).toHaveLength(20_000);
  });

  it("does not mutate the input state", () => {
    const state: BotRuntimeState = initialBotState({ fixed: "value" });
    const snapshot = structuredClone(state);
    runBot(graph(), state, { type: "start" });
    expect(state).toEqual(snapshot);
  });
});
