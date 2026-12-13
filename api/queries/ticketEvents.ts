import { TRPCError } from "@trpc/server";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { TicketActivityEvent, TicketEventType } from "@contracts/helpdesk";
import { ticketEvents, tickets } from "@db/schema";
import type { TicketEventRecord } from "@db/schema";
import { getDb } from "./connection";
import type { TicketTransaction } from "./tickets";

const ACTIVITY_LIMIT = 300;

export interface TicketEventInsert {
  ticketId: number;
  type: TicketEventType;
  actor: string;
  text: string;
  now: Date;
}

type EventExecutor = Pick<TicketTransaction, "insert">;

function toTicketActivityEvent(record: TicketEventRecord): TicketActivityEvent {
  return {
    id: record.id,
    type: record.type as TicketEventType,
    actor: record.actor,
    text: record.text,
    createdAt: record.createdAt.toISOString(),
  };
}

/** Одно событие журнала внутри транзакции сценария. */
export async function insertTicketEvent(tx: EventExecutor, event: TicketEventInsert) {
  await tx.insert(ticketEvents).values({
    ticketId: event.ticketId,
    type: event.type,
    actor: event.actor.slice(0, 160),
    text: event.text.slice(0, 500),
    createdAt: event.now,
  });
}

export async function insertTicketEvents(tx: EventExecutor, events: TicketEventInsert[]) {
  if (events.length === 0) return;
  await tx.insert(ticketEvents).values(events.map((event) => ({
    ticketId: event.ticketId,
    type: event.type,
    actor: event.actor.slice(0, 160),
    text: event.text.slice(0, 500),
    createdAt: event.now,
  })));
}

/** Отдельная запись события вне транзакции (асинхронные исходы: доставка, звонок). */
export async function appendTicketEvent(event: TicketEventInsert) {
  await getDb().insert(ticketEvents).values({
    ticketId: event.ticketId,
    type: event.type,
    actor: event.actor.slice(0, 160),
    text: event.text.slice(0, 500),
    createdAt: event.now,
  });
}

export async function listTicketActivity(ticketId: number): Promise<TicketActivityEvent[]> {
  const db = getDb();
  const [ticket] = await db.select({ id: tickets.id }).from(tickets)
    .where(and(eq(tickets.id, ticketId), isNull(tickets.archivedAt)))
    .limit(1);
  if (!ticket) throw new TRPCError({ code: "NOT_FOUND", message: `Заявка #${ticketId} не найдена` });
  const rows = await db.select().from(ticketEvents)
    .where(eq(ticketEvents.ticketId, ticketId))
    .orderBy(asc(ticketEvents.createdAt), asc(ticketEvents.id))
    .limit(ACTIVITY_LIMIT);
  return rows.map(toTicketActivityEvent);
}
