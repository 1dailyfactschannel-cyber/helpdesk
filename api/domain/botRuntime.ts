import type {
  BotEdge,
  BotExecutionStep,
  BotGraph,
  BotNode,
  BotRunResult,
  BotRuntimeEffect,
  BotRuntimeInput,
  BotRuntimeState,
} from "@contracts/bots";

const MAX_AUTOMATIC_STEPS = 40;
const VARIABLE_NAME = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
const COMMAND_NAME = /^\/[a-z0-9_]{1,31}$/;

export interface BotGraphIssue {
  nodeId?: string;
  message: string;
}

function outgoing(graph: BotGraph, nodeId: string) {
  return graph.edges.filter((edge) => edge.from === nodeId);
}

export function validateBotGraph(graph: BotGraph): BotGraphIssue[] {
  const issues: BotGraphIssue[] = [];
  if (graph.nodes.length < 2) issues.push({ message: "Добавьте хотя бы триггер и один исполняемый блок" });
  if (graph.nodes.length > 60) issues.push({ message: "В сценарии может быть не более 60 блоков" });
  if (graph.edges.length > 140) issues.push({ message: "В сценарии может быть не более 140 связей" });

  const ids = new Set<string>();
  for (const node of graph.nodes) {
    if (ids.has(node.id)) issues.push({ nodeId: node.id, message: `Повторяющийся идентификатор блока ${node.id}` });
    ids.add(node.id);
    if (!node.title.trim()) issues.push({ nodeId: node.id, message: "Укажите название блока" });
    if (node.type === "trigger" && !COMMAND_NAME.test(node.command)) {
      issues.push({ nodeId: node.id, message: "Команда должна иметь вид /start: строчные латинские буквы, цифры и _" });
    }
    if ((node.type === "message" || node.type === "question" || node.type === "handoff") && !node.text.trim()) {
      issues.push({ nodeId: node.id, message: "Заполните текст сообщения" });
    }
    if (node.type === "question" && !VARIABLE_NAME.test(node.variable)) {
      issues.push({ nodeId: node.id, message: "Переменная должна начинаться с латинской буквы и содержать только буквы, цифры и _" });
    }
    if (node.type === "condition") {
      if (!VARIABLE_NAME.test(node.variable)) issues.push({ nodeId: node.id, message: "Укажите корректную переменную условия" });
      if (node.operator !== "exists" && !node.value.trim()) issues.push({ nodeId: node.id, message: "Укажите значение условия" });
    }
    if (node.type === "ticket" && !node.note.trim()) issues.push({ nodeId: node.id, message: "Добавьте заметку для заявки" });
  }

  const triggers = graph.nodes.filter((node) => node.type === "trigger");
  if (triggers.length !== 1) issues.push({ message: "В сценарии должен быть ровно один триггер" });
  const edgeIds = new Set<string>();
  for (const edge of graph.edges) {
    if (edgeIds.has(edge.id)) issues.push({ message: `Повторяющийся идентификатор связи ${edge.id}` });
    edgeIds.add(edge.id);
    if (!ids.has(edge.from) || !ids.has(edge.to)) issues.push({ message: `Связь ${edge.id} указывает на удалённый блок` });
    if (edge.from === edge.to) issues.push({ nodeId: edge.from, message: "Связь блока с самим собой запрещена" });
    if (edge.label && edge.label.length > 64) issues.push({ nodeId: edge.from, message: "Название кнопки не должно превышать 64 символа" });
  }

  for (const node of graph.nodes) {
    const edges = outgoing(graph, node.id);
    if (["trigger", "message", "ticket"].includes(node.type) && edges.length !== 1) {
      issues.push({ nodeId: node.id, message: "Из этого блока должна выходить ровно одна связь" });
    }
    if (node.type === "question") {
      if (edges.length < 1) issues.push({ nodeId: node.id, message: "Добавьте переход после ответа" });
      if (edges.filter((edge) => edge.label).length > 8) issues.push({ nodeId: node.id, message: "У вопроса может быть не более восьми кнопок" });
    }
    if (node.type === "condition") {
      if (edges.filter((edge) => edge.branch === "true").length !== 1 || edges.filter((edge) => edge.branch === "false").length !== 1 || edges.length !== 2) {
        issues.push({ nodeId: node.id, message: "Условие должно иметь по одной ветке «Да» и «Нет»" });
      }
    }
    if (node.type === "handoff" && edges.length > 0) issues.push({ nodeId: node.id, message: "После передачи оператору сценарий завершается" });
  }

  if (triggers.length === 1) {
    const reachable = new Set<string>();
    const queue = [triggers[0].id];
    while (queue.length) {
      const id = queue.shift()!;
      if (reachable.has(id)) continue;
      reachable.add(id);
      queue.push(...outgoing(graph, id).map((edge) => edge.to));
    }
    for (const node of graph.nodes) {
      if (!reachable.has(node.id)) issues.push({ nodeId: node.id, message: `Блок «${node.title}» недостижим из триггера` });
    }
  }
  return issues;
}

export function interpolateBotText(template: string, variables: Record<string, string>) {
  return template.replace(/\{\{\s*([A-Za-z][A-Za-z0-9_]{0,31})\s*\}\}/g, (_match, key: string) => variables[key] ?? "").slice(0, 20_000);
}

function conditionMatches(node: Extract<BotNode, { type: "condition" }>, variables: Record<string, string>) {
  const actual = variables[node.variable] ?? "";
  if (node.operator === "exists") return actual.trim().length > 0;
  if (node.operator === "contains") return actual.toLocaleLowerCase("ru").includes(node.value.toLocaleLowerCase("ru"));
  return actual.trim().toLocaleLowerCase("ru") === node.value.trim().toLocaleLowerCase("ru");
}

function choiceForInput(edges: BotEdge[], input: BotRuntimeInput) {
  if (input.type === "button") return edges.find((edge) => edge.id === input.edgeId) ?? null;
  if (input.type !== "text") return null;
  const text = input.text.trim();
  const exact = edges.find((edge) => edge.label?.trim().toLocaleLowerCase("ru") === text.toLocaleLowerCase("ru"));
  if (exact) return exact;
  const unlabeled = edges.find((edge) => !edge.label);
  if (unlabeled) return unlabeled;
  const targets = new Set(edges.map((edge) => edge.to));
  return targets.size === 1 ? edges[0] : null;
}

function inputLabel(input: BotRuntimeInput) {
  if (input.type === "start") return "Запуск сценария";
  if (input.type === "button") return `Кнопка: ${input.label}`;
  return input.text;
}

export function initialBotState(variables: Record<string, string> = {}): BotRuntimeState {
  return { currentNodeId: null, variables: { ...variables }, status: "active" };
}

export function runBot(graph: BotGraph, current: BotRuntimeState, input: BotRuntimeInput): BotRunResult {
  const state: BotRuntimeState = {
    currentNodeId: current.currentNodeId,
    variables: { ...current.variables },
    status: current.status,
  };
  const effects: BotRuntimeEffect[] = [];
  const steps: BotExecutionStep[] = [
    { nodeId: "input", title: "Входящее событие", type: "input", detail: inputLabel(input).slice(0, 500) },
  ];
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const trigger = graph.nodes.find((node) => node.type === "trigger");

  if (input.type === "command" && input.text.trim().toLocaleLowerCase("ru") === "/operator") {
    state.status = "handoff";
    state.currentNodeId = state.currentNodeId ?? trigger?.id ?? null;
    effects.push({ type: "handoff", nodeId: state.currentNodeId ?? "command", text: "Передаю диалог оператору. Сценарий бота приостановлен." });
    steps.push({ nodeId: "command", title: "Команда /operator", type: "handoff", detail: "Диалог передан оператору" });
    return { state, effects, steps };
  }

  if (!trigger) throw new Error("В сценарии отсутствует триггер");
  if (input.type === "start" || !state.currentNodeId) {
    state.currentNodeId = trigger.id;
    state.status = "active";
  } else if (state.status === "waiting") {
    const question = byId.get(state.currentNodeId);
    if (!question || question.type !== "question") throw new Error("Состояние диалога не соответствует сценарию");
    const edges = outgoing(graph, question.id);
    const selected = choiceForInput(edges, input);
    if (!selected) {
      effects.push({
        type: "message",
        nodeId: question.id,
        text: "Выберите один из предложенных вариантов кнопкой.",
        buttons: edges.filter((edge) => edge.label).map((edge) => ({ id: edge.id, label: edge.label! })),
      });
      steps.push({ nodeId: question.id, title: question.title, type: "question", detail: "Ответ не совпал с вариантами, ожидание повторного ввода" });
      return { state, effects, steps };
    }
    const answer = input.type === "button" ? input.label : input.type === "text" ? input.text.trim() : selected.label ?? "";
    state.variables[question.variable] = answer.slice(0, 4000);
    state.currentNodeId = selected.to;
    state.status = "active";
    steps.push({ nodeId: question.id, title: question.title, type: "question", detail: `${question.variable} = ${answer.slice(0, 200)}` });
  } else if (input.type === "command" && trigger.command === input.text.trim().toLocaleLowerCase("ru")) {
    state.currentNodeId = trigger.id;
    state.status = "active";
  }

  for (let count = 0; count < MAX_AUTOMATIC_STEPS; count += 1) {
    if (!state.currentNodeId) {
      state.status = "completed";
      break;
    }
    const node = byId.get(state.currentNodeId);
    if (!node) throw new Error("Следующий блок сценария не найден");
    const edges = outgoing(graph, node.id);

    if (node.type === "trigger") {
      steps.push({ nodeId: node.id, title: node.title, type: node.type, detail: `Триггер ${node.command}` });
      state.currentNodeId = edges[0]?.to ?? null;
      continue;
    }
    if (node.type === "message") {
      const text = interpolateBotText(node.text, state.variables);
      effects.push({ type: "message", nodeId: node.id, text, buttons: [] });
      steps.push({ nodeId: node.id, title: node.title, type: node.type, detail: "Сообщение подготовлено" });
      state.currentNodeId = edges[0]?.to ?? null;
      continue;
    }
    if (node.type === "question") {
      const text = interpolateBotText(node.text, state.variables);
      const buttons = edges.filter((edge) => edge.label).map((edge) => ({ id: edge.id, label: edge.label! }));
      effects.push({ type: "message", nodeId: node.id, text, buttons });
      steps.push({ nodeId: node.id, title: node.title, type: node.type, detail: `Ожидание переменной ${node.variable}` });
      state.status = "waiting";
      return { state, effects, steps };
    }
    if (node.type === "condition") {
      const matches = conditionMatches(node, state.variables);
      const edge = edges.find((item) => item.branch === (matches ? "true" : "false"));
      steps.push({ nodeId: node.id, title: node.title, type: node.type, detail: matches ? "Условие истинно" : "Условие ложно" });
      state.currentNodeId = edge?.to ?? null;
      continue;
    }
    if (node.type === "ticket") {
      const note = interpolateBotText(node.note, state.variables);
      effects.push({ type: "ticket", nodeId: node.id, priority: node.priority, note });
      steps.push({ nodeId: node.id, title: node.title, type: node.type, detail: `Приоритет: ${node.priority}` });
      state.currentNodeId = edges[0]?.to ?? null;
      continue;
    }
    const text = interpolateBotText(node.text, state.variables);
    effects.push({ type: "handoff", nodeId: node.id, text });
    state.status = "handoff";
    steps.push({ nodeId: node.id, title: node.title, type: node.type, detail: "Диалог передан оператору" });
    return { state, effects, steps };
  }

  if (state.status === "active" && state.currentNodeId) throw new Error("Сценарий превысил лимит автоматических шагов");
  return { state, effects, steps };
}
