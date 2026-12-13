import { asc, eq, and } from "drizzle-orm";
import type { TicketFolder } from "@contracts/folders";
import { ticketFolders } from "@db/schema";
import type { TicketFolderRecord } from "@db/schema";
import { normalizeFolderCriteria } from "../domain/folders";
import { getDb } from "./connection";

function toTicketFolder(record: TicketFolderRecord): TicketFolder {
  return {
    id: record.id,
    name: record.name,
    criteria: normalizeFolderCriteria(record.criteria),
    version: record.version,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export async function listFolders(): Promise<TicketFolder[]> {
  const rows = await getDb().select().from(ticketFolders)
    .orderBy(asc(ticketFolders.position), asc(ticketFolders.id));
  return rows.map(toTicketFolder);
}

export async function getFolder(id: number): Promise<TicketFolder | null> {
  const [row] = await getDb().select().from(ticketFolders).where(eq(ticketFolders.id, id)).limit(1);
  return row ? toTicketFolder(row) : null;
}

export async function countFolders(): Promise<number> {
  const rows = await getDb().select({ id: ticketFolders.id }).from(ticketFolders);
  return rows.length;
}

export async function nextFolderPosition(): Promise<number> {
  const rows = await getDb().select({ position: ticketFolders.position }).from(ticketFolders)
    .orderBy(asc(ticketFolders.position));
  return rows.length === 0 ? 0 : (rows[rows.length - 1]!.position + 1);
}

export async function insertFolder(input: {
  name: string;
  criteria: TicketFolder["criteria"];
  position: number;
}): Promise<number> {
  const [created] = await getDb().insert(ticketFolders).values(input).$returningId();
  return created.id;
}

/** Условное обновление с проверкой версии. null = запись не найдена или версия устарела. */
export async function updateFolder(
  id: number,
  expectedVersion: number,
  patch: { name?: string; criteria?: TicketFolder["criteria"] },
): Promise<TicketFolder | null | "conflict"> {
  const db = getDb();
  const [current] = await db.select().from(ticketFolders).where(eq(ticketFolders.id, id)).limit(1);
  if (!current) return null;
  const [result] = await db.update(ticketFolders).set({
    name: patch.name,
    criteria: patch.criteria,
    version: current.version + 1,
  }).where(and(eq(ticketFolders.id, id), eq(ticketFolders.version, expectedVersion)));
  if ((result as unknown as { affectedRows: number }).affectedRows !== 1) return "conflict";
  return getFolder(id);
}

export async function deleteFolder(id: number): Promise<boolean> {
  const [result] = await getDb().delete(ticketFolders).where(eq(ticketFolders.id, id));
  return (result as unknown as { affectedRows: number }).affectedRows === 1;
}
