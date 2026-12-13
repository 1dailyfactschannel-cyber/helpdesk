import type { ChannelProvider } from "./channels";
import type { Priority } from "./helpdesk";

export const BOT_NODE_TYPES = ["trigger", "message", "question", "condition", "ticket", "handoff"] as const;
export type BotNodeType = (typeof BOT_NODE_TYPES)[number];
export type BotSessionStatus = "active" | "waiting" | "handoff" | "completed";
export type BotConditionOperator = "equals" | "contains" | "exists";

export interface BotNodeBase {
  id: string;
  title: string;
  x: number;
  y: number;
}

export type BotNode = BotNodeBase & (
  | { type: "trigger"; command: string }
  | { type: "message"; text: string }
  | { type: "question"; text: string; variable: string }
  | { type: "condition"; variable: string; operator: BotConditionOperator; value: string }
  | { type: "ticket"; priority: Priority; note: string }
  | { type: "handoff"; text: string }
);

export interface BotEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  branch?: "true" | "false";
}

export interface BotGraph {
  nodes: BotNode[];
  edges: BotEdge[];
}

export interface BotButton {
  id: string;
  label: string;
}

export interface BotRuntimeState {
  currentNodeId: string | null;
  variables: Record<string, string>;
  status: BotSessionStatus;
}

export type BotRuntimeInput =
  | { type: "start" }
  | { type: "text"; text: string }
  | { type: "command"; text: string }
  | { type: "button"; edgeId: string; label: string };

export type BotRuntimeEffect =
  | { type: "message"; nodeId: string; text: string; buttons: BotButton[] }
  | { type: "ticket"; nodeId: string; priority: Priority; note: string }
  | { type: "handoff"; nodeId: string; text: string };

export interface BotExecutionStep {
  nodeId: string;
  title: string;
  type: BotNodeType | "input";
  detail: string;
}

export interface BotRunResult {
  state: BotRuntimeState;
  effects: BotRuntimeEffect[];
  steps: BotExecutionStep[];
}

export interface BotSummary {
  id: number;
  name: string;
  provider: ChannelProvider;
  draftRevision: number;
  publishedVersion: number | null;
  publishedGraphRevision: number | null;
  hasUnpublishedChanges: boolean;
  activeSessions: number;
  updatedAt: string;
}

export interface BotVersionSummary {
  id: number;
  version: number;
  graphRevision: number;
  createdAt: string;
}

export interface BotExecutionLog {
  id: number;
  sessionKey: string;
  source: "channel" | "emulator";
  input: string;
  status: BotSessionStatus | "error";
  steps: BotExecutionStep[];
  createdAt: string;
}

export interface BotDetail {
  bot: BotSummary;
  graph: BotGraph;
  versions: BotVersionSummary[];
  logs: BotExecutionLog[];
}

export interface BotWorkspace {
  bots: BotSummary[];
}

export interface EmulatorMessage {
  id: string;
  kind: "bot" | "user" | "system";
  text: string;
  buttons: BotButton[];
}

export interface EmulatorSession {
  id: string;
  revision: number;
  status: BotSessionStatus;
  messages: EmulatorMessage[];
  variables: Record<string, string>;
  lastSteps: BotExecutionStep[];
}

export const DEFAULT_BOT_GRAPH: BotGraph = {
  nodes: [
    { id: "start", type: "trigger", title: "Новый диалог", command: "/start", x: 24, y: 80 },
    { id: "welcome", type: "message", title: "Приветствие", text: "Здравствуйте, {{contact}}! Я помогу передать вопрос в поддержку.", x: 250, y: 80 },
    { id: "topic", type: "question", title: "Тема обращения", text: "Выберите тему или напишите свой вариант.", variable: "topic", x: 476, y: 80 },
    { id: "route", type: "condition", title: "Нужен оператор?", variable: "topic", operator: "equals", value: "Нужен оператор", x: 702, y: 80 },
    { id: "details", type: "question", title: "Описание вопроса", text: "Опишите ситуацию одним сообщением. Оно попадёт в заявку #{{ticketId}}.", variable: "details", x: 702, y: 310 },
    { id: "classify", type: "ticket", title: "Настроить заявку", priority: "Средний", note: "Тема: {{topic}}. Описание: {{details}}", x: 928, y: 310 },
    { id: "operator", type: "handoff", title: "Передать оператору", text: "Спасибо! Передаю диалог оператору. История и данные обращения сохранены.", x: 1154, y: 80 },
  ],
  edges: [
    { id: "e-start", from: "start", to: "welcome" },
    { id: "e-welcome", from: "welcome", to: "topic" },
    { id: "e-tech", from: "topic", to: "route", label: "Техническая проблема" },
    { id: "e-billing", from: "topic", to: "route", label: "Оплата и заказ" },
    { id: "e-operator", from: "topic", to: "route", label: "Нужен оператор" },
    { id: "e-route-yes", from: "route", to: "operator", branch: "true" },
    { id: "e-route-no", from: "route", to: "details", branch: "false" },
    { id: "e-details", from: "details", to: "classify" },
    { id: "e-classify", from: "classify", to: "operator" },
  ],
};
