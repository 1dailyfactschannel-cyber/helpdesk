import type {
  BotDetail,
  BotExecutionStep,
  BotGraph,
  BotRuntimeInput,
  BotSummary,
  BotWorkspace,
  EmulatorSession,
} from "@contracts/bots";
import type { BotEmulatorSessionRecord, BotRecord } from "@db/schema";
import { ApplicationError } from "../applicationError";
import { initialBotState, runBot, validateBotGraph } from "../domain/botRuntime";
import * as queries from "../queries/bots";
import type { ChannelInboundHook } from "../queries/channels";

async function toSummary(record: BotRecord): Promise<BotSummary> {
  return {
    id: record.id,
    name: record.name,
    provider: record.provider,
    draftRevision: record.draftRevision,
    publishedVersion: record.publishedVersion,
    publishedGraphRevision: record.publishedGraphRevision,
    hasUnpublishedChanges: record.publishedVersion === null || record.publishedGraphRevision !== record.draftRevision,
    activeSessions: await queries.countActiveBotSessions(record.id),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export async function getBotWorkspace(): Promise<BotWorkspace> {
  await Promise.all([queries.ensureDefaultBot("Telegram"), queries.ensureDefaultBot("MAX")]);
  const records = await queries.listBotRecords();
  return { bots: await Promise.all(records.map(toSummary)) };
}

export async function getBotDetail(botId: number): Promise<BotDetail> {
  const record = await queries.requireBotRecord(botId);
  const [versions, logs] = await Promise.all([
    queries.listBotVersionRecords(botId),
    queries.listBotExecutionLogs(botId),
  ]);
  return {
    bot: await toSummary(record),
    graph: record.draftGraph,
    versions: versions.map((version) => ({
      id: version.id,
      version: version.version,
      graphRevision: version.graphRevision,
      createdAt: version.createdAt.toISOString(),
    })),
    logs: logs.map((log) => ({
      id: log.id,
      sessionKey: log.sessionKey,
      source: log.source,
      input: log.input,
      status: log.status,
      steps: log.steps,
      createdAt: log.createdAt.toISOString(),
    })),
  };
}

export function validateDraftGraph(graph: BotGraph) {
  return validateBotGraph(graph);
}

function assertValidGraph(graph: BotGraph) {
  const issues = validateBotGraph(graph);
  if (issues.length) {
    throw new ApplicationError("VALIDATION_ERROR", issues.slice(0, 8).map((issue) => issue.message).join(" · "));
  }
}

export async function saveBotDraft(input: { botId: number; expectedRevision: number; name: string; graph: BotGraph }) {
  assertValidGraph(input.graph);
  await queries.saveBotDraft(input);
  return getBotDetail(input.botId);
}

export async function publishBot(botId: number, expectedRevision: number) {
  const bot = await queries.requireBotRecord(botId);
  if (bot.draftRevision !== expectedRevision) {
    throw new ApplicationError("CONFLICT", "Черновик изменился. Обновите редактор перед публикацией.");
  }
  assertValidGraph(bot.draftGraph);
  const published = await queries.publishBotRecord(botId, expectedRevision);
  return { detail: await getBotDetail(botId), publishedVersion: published.version.version };
}

export async function rollbackBot(botId: number, expectedRevision: number, version: number) {
  await queries.rollbackBotRecord(botId, expectedRevision, version);
  return getBotDetail(botId);
}

function toEmulator(record: BotEmulatorSessionRecord, lastSteps: BotExecutionStep[] = []): EmulatorSession {
  return {
    id: record.id,
    revision: record.revision,
    status: record.state.status,
    messages: record.messages,
    variables: record.state.variables,
    lastSteps,
  };
}

export async function startEmulator(botId: number): Promise<EmulatorSession> {
  const bot = await queries.requireBotRecord(botId);
  assertValidGraph(bot.draftGraph);
  const result = runBot(bot.draftGraph, initialBotState({
    contact: "Тестовый клиент",
    channel: bot.provider,
    ticketId: "демо",
    input: "/start",
  }), { type: "start" });
  const record = await queries.createEmulatorRecord(bot, result);
  return toEmulator(record, result.steps);
}

export async function advanceEmulator(input: {
  sessionId: string;
  expectedRevision: number;
  input: BotRuntimeInput;
}) {
  const userText = input.input.type === "start" ? "Запуск" : input.input.type === "button" ? input.input.label : input.input.text;
  const result = await queries.advanceEmulatorRecord(
    input.sessionId,
    input.expectedRevision,
    userText,
    (graph, state) => runBot(graph, state, input.input),
  );
  return toEmulator(result.session, result.steps);
}

export function channelBotHook(): ChannelInboundHook {
  return (tx, context) => queries.runChannelBotInTransaction(
    tx,
    context,
    (graph, state, input) => runBot(graph, state, input),
  );
}
