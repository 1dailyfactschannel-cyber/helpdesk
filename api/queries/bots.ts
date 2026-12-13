import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq } from "drizzle-orm";
import {
  botEmulatorSessions,
  botExecutionLogs,
  bots,
  botSessions,
  botVersions,
} from "@db/schema";
import type { BotRecord, BotSessionRecord, BotVersionRecord } from "@db/schema";
import { DEFAULT_BOT_GRAPH } from "@contracts/bots";
import type {
  BotGraph,
  BotRunResult,
  BotRuntimeInput,
  BotRuntimeState,
  EmulatorMessage,
} from "@contracts/bots";
import type { ChannelProvider } from "@contracts/channels";
import { ApplicationError } from "../applicationError";
import { getDb } from "./connection";
import type { TicketTransaction } from "./tickets";
import { addTicketMessageInTransaction, updateTicketRecordInTransaction } from "./tickets";
import { stageChannelDelivery } from "./channels";
import type { ChannelInboundContext, ChannelInboundHookResult } from "./channels";

type Transaction = TicketTransaction;

export async function ensureDefaultBot(provider: ChannelProvider) {
  const [existing] = await getDb().select().from(bots).where(eq(bots.provider, provider)).orderBy(asc(bots.id)).limit(1);
  if (existing) return existing;
  const now = new Date();
  const [created] = await getDb().insert(bots).values({
    provider,
    name: provider === "Telegram" ? "Первичная обработка Telegram" : "Первичная обработка MAX",
    draftGraph: structuredClone(DEFAULT_BOT_GRAPH),
    draftRevision: 1,
    createdAt: now,
    updatedAt: now,
  }).$returningId();
  return getBotRecord(created.id);
}

export async function getBotRecord(id: number) {
  const [record] = await getDb().select().from(bots).where(eq(bots.id, id)).limit(1);
  return record ?? null;
}

export async function requireBotRecord(id: number) {
  const record = await getBotRecord(id);
  if (!record) throw new ApplicationError("NOT_FOUND", "Бот не найден");
  return record;
}

export async function listBotRecords() {
  return getDb().select().from(bots).orderBy(asc(bots.id));
}

export async function countActiveBotSessions(botId: number) {
  const [row] = await getDb().select({ value: count() }).from(botSessions)
    .where(and(eq(botSessions.botId, botId), eq(botSessions.status, "waiting")));
  return row.value;
}

export async function listBotVersionRecords(botId: number) {
  return getDb().select().from(botVersions).where(eq(botVersions.botId, botId))
    .orderBy(desc(botVersions.version)).limit(30);
}

export async function listBotExecutionLogs(botId: number, limit = 30) {
  return getDb().select().from(botExecutionLogs).where(eq(botExecutionLogs.botId, botId))
    .orderBy(desc(botExecutionLogs.createdAt), desc(botExecutionLogs.id)).limit(limit);
}

export async function saveBotDraft(input: {
  botId: number;
  expectedRevision: number;
  name: string;
  graph: BotGraph;
}) {
  const [result] = await getDb().update(bots).set({
    name: input.name,
    draftGraph: input.graph,
    draftRevision: input.expectedRevision + 1,
    updatedAt: new Date(),
  }).where(and(eq(bots.id, input.botId), eq(bots.draftRevision, input.expectedRevision)));
  if (result.affectedRows !== 1) {
    throw new ApplicationError("CONFLICT", "Черновик изменился в другой вкладке. Загрузите серверную версию перед сохранением.");
  }
  return requireBotRecord(input.botId);
}

export async function publishBotRecord(botId: number, expectedRevision: number) {
  return getDb().transaction(async (tx) => {
    const [bot] = await tx.select().from(bots).where(eq(bots.id, botId)).limit(1);
    if (!bot) throw new ApplicationError("NOT_FOUND", "Бот не найден");
    if (bot.draftRevision !== expectedRevision) {
      throw new ApplicationError("CONFLICT", "Черновик изменился. Обновите редактор перед публикацией.");
    }
    const [latest] = await tx.select().from(botVersions).where(eq(botVersions.botId, botId))
      .orderBy(desc(botVersions.version)).limit(1);
    const version = (latest?.version ?? 0) + 1;
    const now = new Date();
    const [created] = await tx.insert(botVersions).values({
      botId,
      version,
      graphRevision: bot.draftRevision,
      graph: bot.draftGraph,
      createdAt: now,
    }).$returningId();
    const [updated] = await tx.update(bots).set({
      publishedVersion: version,
      publishedGraphRevision: bot.draftRevision,
      updatedAt: now,
    }).where(and(eq(bots.id, botId), eq(bots.draftRevision, expectedRevision)));
    if (updated.affectedRows !== 1) throw new ApplicationError("CONFLICT", "Черновик изменился во время публикации");
    const [published] = await tx.select().from(botVersions).where(eq(botVersions.id, created.id)).limit(1);
    return { bot: await requireBotRecord(botId), version: published };
  });
}

export async function rollbackBotRecord(botId: number, expectedRevision: number, version: number) {
  return getDb().transaction(async (tx) => {
    const [bot] = await tx.select().from(bots).where(eq(bots.id, botId)).limit(1);
    const [target] = await tx.select().from(botVersions).where(and(
      eq(botVersions.botId, botId),
      eq(botVersions.version, version),
    )).limit(1);
    if (!bot || !target) throw new ApplicationError("NOT_FOUND", "Версия бота не найдена");
    if (bot.draftRevision !== expectedRevision) {
      throw new ApplicationError("CONFLICT", "Черновик изменился. Обновите редактор перед откатом.");
    }
    const nextRevision = bot.draftRevision + 1;
    const [result] = await tx.update(bots).set({
      draftGraph: target.graph,
      draftRevision: nextRevision,
      publishedVersion: target.version,
      publishedGraphRevision: nextRevision,
      updatedAt: new Date(),
    }).where(and(eq(bots.id, botId), eq(bots.draftRevision, expectedRevision)));
    if (result.affectedRows !== 1) throw new ApplicationError("CONFLICT", "Черновик изменился во время отката");
    return requireBotRecord(botId);
  });
}

function emulatorMessages(result: BotRunResult): EmulatorMessage[] {
  const messages: EmulatorMessage[] = [];
  for (const [index, effect] of result.effects.entries()) {
    const id = `${Date.now()}-${index}-${effect.nodeId}`;
    if (effect.type === "message") {
      messages.push({ id, kind: "bot", text: effect.text, buttons: effect.buttons });
    } else if (effect.type === "ticket") {
      messages.push({ id, kind: "system", text: `Демо: приоритет заявки — ${effect.priority}. ${effect.note}`, buttons: [] });
    } else {
      if (effect.text) messages.push({ id, kind: "bot", text: effect.text, buttons: [] });
      messages.push({ id: `${id}-handoff`, kind: "system", text: "Демо: диалог передан оператору, реальная заявка не изменена.", buttons: [] });
    }
  }
  return messages;
}

export async function createEmulatorRecord(bot: BotRecord, result: BotRunResult) {
  const id = randomUUID();
  const now = new Date();
  const messages = emulatorMessages(result);
  await getDb().transaction(async (tx) => {
    await tx.insert(botEmulatorSessions).values({
      id,
      botId: bot.id,
      graph: bot.draftGraph,
      state: result.state,
      messages,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    });
    await tx.insert(botExecutionLogs).values({
      botId: bot.id,
      versionId: null,
      sessionKey: `e:${id}`,
      source: "emulator",
      channelEventId: null,
      input: "Запуск эмулятора",
      status: result.state.status,
      steps: result.steps,
      createdAt: now,
    });
  });
  const [record] = await getDb().select().from(botEmulatorSessions).where(eq(botEmulatorSessions.id, id)).limit(1);
  return record;
}

export async function advanceEmulatorRecord(
  sessionId: string,
  expectedRevision: number,
  userText: string,
  execute: (graph: BotGraph, state: BotRuntimeState) => BotRunResult,
) {
  return getDb().transaction(async (tx) => {
    const [session] = await tx.select().from(botEmulatorSessions).where(eq(botEmulatorSessions.id, sessionId)).limit(1);
    if (!session) throw new ApplicationError("NOT_FOUND", "Сессия эмулятора не найдена. Запустите тест заново.");
    if (session.revision !== expectedRevision) {
      throw new ApplicationError("CONFLICT", "Эмулятор уже обработал другое действие. Обновите состояние теста.");
    }
    const result = execute(session.graph, session.state);
    const userMessage: EmulatorMessage = {
      id: `${Date.now()}-user`,
      kind: "user",
      text: userText,
      buttons: [],
    };
    const messages = [...session.messages, userMessage, ...emulatorMessages(result)];
    const now = new Date();
    const [updated] = await tx.update(botEmulatorSessions).set({
      state: result.state,
      messages,
      revision: expectedRevision + 1,
      updatedAt: now,
    }).where(and(eq(botEmulatorSessions.id, sessionId), eq(botEmulatorSessions.revision, expectedRevision)));
    if (updated.affectedRows !== 1) throw new ApplicationError("CONFLICT", "Сессия эмулятора изменилась");
    await tx.insert(botExecutionLogs).values({
      botId: session.botId,
      versionId: null,
      sessionKey: `e:${sessionId}`,
      source: "emulator",
      channelEventId: null,
      input: userText,
      status: result.state.status,
      steps: result.steps,
      createdAt: now,
    });
    return {
      session: { ...session, state: result.state, messages, revision: expectedRevision + 1, updatedAt: now },
      steps: result.steps,
    };
  });
}

async function latestPublishedBot(tx: Transaction, provider: ChannelProvider) {
  const [row] = await tx.select({ bot: bots, version: botVersions }).from(bots)
    .innerJoin(botVersions, and(
      eq(botVersions.botId, bots.id),
      eq(botVersions.version, bots.publishedVersion),
    ))
    .where(eq(bots.provider, provider))
    .orderBy(desc(botVersions.createdAt), desc(botVersions.id))
    .limit(1);
  return row ?? null;
}

async function pinnedBot(tx: Transaction, session: BotSessionRecord) {
  const [row] = await tx.select({ bot: bots, version: botVersions }).from(bots)
    .innerJoin(botVersions, eq(botVersions.botId, bots.id))
    .where(and(eq(bots.id, session.botId), eq(botVersions.id, session.versionId)))
    .limit(1);
  if (!row) throw new ApplicationError("NOT_FOUND", "Закреплённая версия сценария не найдена");
  return row;
}

function commandText(text: string) {
  return text.trim().split(/\s+/)[0].toLocaleLowerCase("ru");
}

function channelRuntimeInput(context: ChannelInboundContext, sessionId: number): BotRuntimeInput {
  const incoming = context.incoming;
  if (incoming.kind === "button") {
    const match = /^b:(\d+):([A-Za-z0-9_-]+)$/.exec(incoming.callbackData ?? "");
    return {
      type: "button",
      edgeId: match && Number(match[1]) === sessionId ? match[2] : "invalid",
      label: incoming.text,
    };
  }
  if (incoming.kind === "command") return { type: "command", text: commandText(incoming.text) };
  return { type: "text", text: incoming.text };
}

function initialChannelState(context: ChannelInboundContext): BotRuntimeState {
  return {
    currentNodeId: null,
    variables: {
      contact: context.incoming.displayName,
      channel: context.account.provider,
      ticketId: String(context.ticketId),
      input: context.incoming.text.slice(0, 4000),
    },
    status: "active",
  };
}

export async function runChannelBotInTransaction(
  tx: Transaction,
  context: ChannelInboundContext,
  execute: (graph: BotGraph, state: BotRuntimeState, input: BotRuntimeInput) => BotRunResult,
): Promise<ChannelInboundHookResult | null> {
  const [existing] = await tx.select().from(botSessions)
    .where(eq(botSessions.conversationId, context.conversationId)).limit(1);
  const isStart = context.incoming.kind === "command" && commandText(context.incoming.text) === "/start";
  if (existing?.status === "handoff" && !isStart) return null;

  let selected: { bot: BotRecord; version: BotVersionRecord } | null = null;
  let state: BotRuntimeState;
  let result: BotRunResult;
  let sessionId: number;
  let nextRevision: number;

  if (!existing || existing.status === "completed" || isStart) {
    selected = await latestPublishedBot(tx, context.account.provider);
    if (!selected) return null;
    state = initialChannelState(context);
    result = execute(selected.version.graph, state, { type: "start" });
    if (existing) {
      sessionId = existing.id;
      nextRevision = existing.revision + 1;
      const [updated] = await tx.update(botSessions).set({
        botId: selected.bot.id,
        versionId: selected.version.id,
        ticketId: context.ticketId,
        currentNodeId: result.state.currentNodeId,
        variables: result.state.variables,
        status: result.state.status,
        revision: nextRevision,
        updatedAt: new Date(),
      }).where(and(eq(botSessions.id, existing.id), eq(botSessions.revision, existing.revision)));
      if (updated.affectedRows !== 1) throw new ApplicationError("CONFLICT", "Диалог бота изменился параллельным событием");
    } else {
      const now = new Date();
      const [created] = await tx.insert(botSessions).values({
        botId: selected.bot.id,
        versionId: selected.version.id,
        conversationId: context.conversationId,
        ticketId: context.ticketId,
        currentNodeId: result.state.currentNodeId,
        variables: result.state.variables,
        status: result.state.status,
        revision: 1,
        createdAt: now,
        updatedAt: now,
      }).$returningId();
      sessionId = created.id;
      nextRevision = 1;
    }
  } else {
    selected = await pinnedBot(tx, existing);
    sessionId = existing.id;
    nextRevision = existing.revision + 1;
    state = {
      currentNodeId: existing.currentNodeId,
      variables: { ...existing.variables, ticketId: String(context.ticketId), contact: context.incoming.displayName },
      status: existing.status,
    };
    result = execute(selected.version.graph, state, channelRuntimeInput(context, sessionId));
    const [updated] = await tx.update(botSessions).set({
      currentNodeId: result.state.currentNodeId,
      variables: result.state.variables,
      status: result.state.status,
      revision: nextRevision,
      updatedAt: new Date(),
    }).where(and(eq(botSessions.id, existing.id), eq(botSessions.revision, existing.revision)));
    if (updated.affectedRows !== 1) throw new ApplicationError("CONFLICT", "Диалог бота изменился параллельным событием");
  }

  const webhookEventIds: string[] = [];
  const deliveryIds: number[] = [];
  const author = `Бот · ${selected.bot.name}`.slice(0, 160);
  const behavior = { author, activateTicket: false, countFirstResponse: false, preserveUnread: true };

  for (const effect of result.effects) {
    if (effect.type === "message") {
      const providerButtons = effect.buttons.map((button) => ({ id: `b:${sessionId}:${button.id}`, label: button.label }));
      const added = await addTicketMessageInTransaction(tx, context.ticketId, null, {
        kind: "bot",
        text: effect.text,
      }, behavior, (messageTx, messageContext) => stageChannelDelivery(messageTx, messageContext, providerButtons));
      webhookEventIds.push(added.eventId);
      if (added.deliveryId) deliveryIds.push(added.deliveryId);
    } else if (effect.type === "ticket") {
      const updatedEvent = await updateTicketRecordInTransaction(tx, context.ticketId, null, { priority: effect.priority }, { actor: author });
      if (updatedEvent) webhookEventIds.push(updatedEvent);
      const note = await addTicketMessageInTransaction(tx, context.ticketId, null, {
        kind: "system",
        text: effect.note,
      }, behavior);
      webhookEventIds.push(note.eventId);
    } else {
      if (effect.text) {
        const added = await addTicketMessageInTransaction(tx, context.ticketId, null, {
          kind: "bot",
          text: effect.text,
        }, behavior, (messageTx, messageContext) => stageChannelDelivery(messageTx, messageContext));
        webhookEventIds.push(added.eventId);
        if (added.deliveryId) deliveryIds.push(added.deliveryId);
      }
      const handoffEvent = await updateTicketRecordInTransaction(tx, context.ticketId, null, { status: "В работе" }, { actor: author });
      if (handoffEvent) webhookEventIds.push(handoffEvent);
    }
  }

  await tx.insert(botExecutionLogs).values({
    botId: selected.bot.id,
    versionId: selected.version.id,
    sessionKey: `c:${sessionId}`,
    source: "channel",
    channelEventId: context.eventId,
    input: context.incoming.text,
    status: result.state.status,
    steps: result.steps,
    createdAt: new Date(),
  });
  return { webhookEventIds, deliveryIds };
}
