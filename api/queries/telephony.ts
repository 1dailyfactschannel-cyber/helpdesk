import { and, asc, desc, eq } from "drizzle-orm";
import { telephonyCalls, telephonySettings } from "@db/schema";
import type { TelephonyCallRecord, TelephonySettingsRecord } from "@db/schema";
import { getDb } from "./connection";

export async function getTelephonySettingsRecord() {
  const [record] = await getDb().select().from(telephonySettings).orderBy(asc(telephonySettings.id)).limit(1);
  return record ?? null;
}

export async function insertTelephonySettings(input: Omit<typeof telephonySettings.$inferInsert, "id" | "createdAt" | "updatedAt">) {
  const now = new Date();
  const [created] = await getDb().insert(telephonySettings).values({ ...input, createdAt: now, updatedAt: now }).$returningId();
  const [record] = await getDb().select().from(telephonySettings).where(eq(telephonySettings.id, created.id)).limit(1);
  return record;
}

export async function updateTelephonySettingsRecord(
  id: number,
  expectedVersion: number,
  patch: Partial<Omit<TelephonySettingsRecord, "id" | "createdAt" | "updatedAt">>,
) {
  const [result] = await getDb().update(telephonySettings).set({
    ...patch,
    version: expectedVersion + 1,
    updatedAt: new Date(),
  }).where(and(eq(telephonySettings.id, id), eq(telephonySettings.version, expectedVersion)));
  return result.affectedRows === 1;
}

export async function updateTelephonyConnectionState(
  id: number,
  patch: Partial<Pick<TelephonySettingsRecord, "enabled" | "status" | "lastError" | "lastCheckedAt" | "lastCallAt">>,
) {
  const current = await getTelephonySettingsRecord();
  if (!current || current.id !== id) return false;
  return updateTelephonySettingsRecord(id, current.version, patch);
}

export async function insertTelephonyCall(input: {
  actionId: string;
  ticketId: number;
  customerName: string;
  destination: string;
  operatorExtension: string;
}) {
  const now = new Date();
  const [created] = await getDb().insert(telephonyCalls).values({
    ...input,
    status: "pending",
    createdAt: now,
  }).$returningId();
  const [record] = await getDb().select().from(telephonyCalls).where(eq(telephonyCalls.id, created.id)).limit(1);
  return record;
}

export async function finishTelephonyCall(
  id: number,
  result: { status: "initiated" | "failed"; providerResponse?: string | null; error?: string | null },
) {
  const now = new Date();
  await getDb().update(telephonyCalls).set({
    status: result.status,
    providerResponse: result.providerResponse ?? null,
    error: result.error ?? null,
    initiatedAt: result.status === "initiated" ? now : null,
  }).where(eq(telephonyCalls.id, id));
  const [record] = await getDb().select().from(telephonyCalls).where(eq(telephonyCalls.id, id)).limit(1);
  return record;
}

export async function listRecentTelephonyCalls(limit = 12): Promise<TelephonyCallRecord[]> {
  return getDb().select().from(telephonyCalls).orderBy(desc(telephonyCalls.createdAt), desc(telephonyCalls.id)).limit(limit);
}
