import { randomUUID } from "node:crypto";
import type {
  OriginateCallResult,
  SaveTelephonySettingsInput,
  TelephonyCall,
  TelephonyOverview,
  TelephonySettings,
} from "@contracts/telephony";
import type { TelephonyCallRecord, TelephonySettingsRecord } from "@db/schema";
import { ApplicationError } from "../applicationError";
import { decryptChannelToken, encryptChannelToken, getChannelEncryptionStatus } from "../channelCrypto";
import { buildOriginateAction, cleanProviderMessage, normalizeDestination } from "../domain/telephony";
import { originateAmi, pingAmi } from "../integrations/asteriskAmi";
import type { AmiConnectionConfig } from "../integrations/asteriskAmi";
import { log } from "../lib/logger";
import {
  finishTelephonyCall,
  getTelephonySettingsRecord,
  insertTelephonyCall,
  insertTelephonySettings,
  listRecentTelephonyCalls,
  updateTelephonyConnectionState,
  updateTelephonySettingsRecord,
} from "../queries/telephony";
import { addTicketMessage, getWorkspaceTicket } from "./ticketService";
import { appendTicketEvent } from "../queries/ticketEvents";
import { callActivityText } from "../domain/ticketActivity";

/** Звонок фиксируется в журнале заявки; сбой журнала не должен маскировать результат вызова. */
async function recordCallEvent(ticketId: number, outcome: "initiated" | "failed", destination: string, detail?: string) {
  try {
    await appendTicketEvent({
      ticketId,
      type: "call",
      actor: "Телефония",
      text: callActivityText(outcome, destination, detail),
      now: new Date(),
    });
  } catch (error) {
    log.error("call activity event deferred", {
      ticketId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

function settingsDto(record: TelephonySettingsRecord): TelephonySettings {
  return {
    id: record.id,
    version: record.version,
    sipServer: record.sipServer,
    sipPort: record.sipPort,
    sipTransport: record.sipTransport,
    sipExtension: record.sipExtension,
    sipDisplayName: record.sipDisplayName,
    sipSecretConfigured: Boolean(record.sipSecretCiphertext),
    amiHost: record.amiHost,
    amiPort: record.amiPort,
    amiUseTls: record.amiUseTls,
    amiUsername: record.amiUsername,
    amiSecretConfigured: Boolean(record.amiSecretCiphertext),
    dialContext: record.dialContext,
    callerId: record.callerId,
    callTimeoutSeconds: record.callTimeoutSeconds,
    enabled: record.enabled,
    status: record.status,
    lastError: record.lastError,
    lastCheckedAt: record.lastCheckedAt?.toISOString() ?? null,
    lastCallAt: record.lastCallAt?.toISOString() ?? null,
    updatedAt: record.updatedAt.toISOString(),
  };
}

function callDto(record: TelephonyCallRecord): TelephonyCall {
  return {
    id: record.id,
    actionId: record.actionId,
    ticketId: record.ticketId,
    customerName: record.customerName,
    destination: record.destination,
    operatorExtension: record.operatorExtension,
    status: record.status,
    providerResponse: record.providerResponse,
    error: record.error,
    createdAt: record.createdAt.toISOString(),
    initiatedAt: record.initiatedAt?.toISOString() ?? null,
  };
}

function amiConfig(record: TelephonySettingsRecord): AmiConnectionConfig {
  return {
    host: record.amiHost,
    port: record.amiPort,
    username: record.amiUsername,
    secret: decryptChannelToken(record.amiSecretCiphertext),
    useTls: record.amiUseTls,
  };
}

export async function getTelephonyOverview(): Promise<TelephonyOverview> {
  const [settings, calls] = await Promise.all([getTelephonySettingsRecord(), listRecentTelephonyCalls()]);
  return {
    ...getChannelEncryptionStatus(),
    settings: settings ? settingsDto(settings) : null,
    recentCalls: calls.map(callDto),
  };
}

export async function saveTelephonySettings(input: SaveTelephonySettingsInput) {
  const current = await getTelephonySettingsRecord();
  if (!current && (!input.sipSecret || !input.amiSecret)) {
    throw new ApplicationError("VALIDATION_ERROR", "При первом подключении укажите пароль SIP и секрет AMI");
  }
  if (current && input.expectedVersion !== current.version) {
    throw new ApplicationError("CONFLICT", "Настройки телефонии изменены в другой сессии. Обновите форму перед сохранением.");
  }
  const values = {
    sipServer: input.sipServer,
    sipPort: input.sipPort,
    sipTransport: input.sipTransport,
    sipExtension: input.sipExtension,
    sipDisplayName: input.sipDisplayName,
    sipSecretCiphertext: input.sipSecret ? encryptChannelToken(input.sipSecret) : current?.sipSecretCiphertext,
    amiHost: input.amiHost,
    amiPort: input.amiPort,
    amiUseTls: input.amiUseTls,
    amiUsername: input.amiUsername,
    amiSecretCiphertext: input.amiSecret ? encryptChannelToken(input.amiSecret) : current?.amiSecretCiphertext,
    dialContext: input.dialContext,
    callerId: input.callerId ?? "",
    callTimeoutSeconds: input.callTimeoutSeconds,
    enabled: false,
    status: "pending" as const,
    lastError: null,
    lastCheckedAt: null,
    version: 1,
  };
  if (!values.sipSecretCiphertext || !values.amiSecretCiphertext) {
    throw new ApplicationError("PRECONDITION_FAILED", "Сохранённые секреты телефонии недоступны. Введите их повторно.");
  }
  if (current) {
    const updated = await updateTelephonySettingsRecord(current.id, current.version, values);
    if (!updated) throw new ApplicationError("CONFLICT", "Настройки телефонии изменились. Обновите форму и повторите сохранение.");
  } else {
    await insertTelephonySettings(values);
  }
  const saved = await getTelephonySettingsRecord();
  if (!saved) throw new Error("Не удалось прочитать сохранённые настройки телефонии");
  return settingsDto(saved);
}

export async function checkTelephonyConnection() {
  const current = await getTelephonySettingsRecord();
  if (!current) throw new ApplicationError("NOT_FOUND", "Сначала сохраните настройки FreePBX");
  try {
    await pingAmi(amiConfig(current));
    await updateTelephonyConnectionState(current.id, {
      enabled: true,
      status: "connected",
      lastError: null,
      lastCheckedAt: new Date(),
    });
  } catch (error) {
    const message = error instanceof ApplicationError ? error.message : "Проверка FreePBX AMI завершилась ошибкой";
    await updateTelephonyConnectionState(current.id, {
      enabled: false,
      status: "error",
      lastError: message,
      lastCheckedAt: new Date(),
    });
    throw error;
  }
  const saved = await getTelephonySettingsRecord();
  if (!saved) throw new ApplicationError("NOT_FOUND", "Настройки телефонии были удалены");
  return settingsDto(saved);
}

export async function disableTelephony() {
  const current = await getTelephonySettingsRecord();
  if (!current) throw new ApplicationError("NOT_FOUND", "Настройки телефонии ещё не созданы");
  await updateTelephonyConnectionState(current.id, {
    enabled: false,
    status: "disabled",
    lastError: null,
    lastCheckedAt: new Date(),
  });
  const saved = await getTelephonySettingsRecord();
  if (!saved) throw new ApplicationError("NOT_FOUND", "Настройки телефонии были удалены");
  return settingsDto(saved);
}

export async function originateTelephonyCall(input: { ticketId: number; expectedVersion: number }): Promise<OriginateCallResult> {
  const [settings, ticket] = await Promise.all([getTelephonySettingsRecord(), getWorkspaceTicket(input.ticketId)]);
  if (!settings || !settings.enabled || settings.status !== "connected") {
    throw new ApplicationError("PRECONDITION_FAILED", "Сначала сохраните настройки FreePBX и успешно проверьте AMI в разделе «Параметры → Телефония»");
  }
  const destination = normalizeDestination(ticket.phone);
  const actionId = `helpdesk-call-${randomUUID()}`;
  const pending = await insertTelephonyCall({
    actionId,
    ticketId: ticket.id,
    customerName: ticket.customer,
    destination,
    operatorExtension: settings.sipExtension,
  });
  try {
    const response = await originateAmi(amiConfig(settings), buildOriginateAction({
      actionId,
      operatorExtension: settings.sipExtension,
      destination,
      dialContext: settings.dialContext,
      callerId: settings.callerId || undefined,
      callTimeoutSeconds: settings.callTimeoutSeconds,
      ticketId: ticket.id,
    }));
    const providerResponse = cleanProviderMessage(response.get("message"), "Originate принят FreePBX");
    const initiated = await finishTelephonyCall(pending.id, { status: "initiated", providerResponse });
    await updateTelephonyConnectionState(settings.id, { lastCallAt: new Date() });
    await recordCallEvent(ticket.id, "initiated", destination);
    let timelineRecorded = true;
    try {
      await addTicketMessage(ticket.id, input.expectedVersion, {
        kind: "system",
        text: `FreePBX принял исходящий вызов · MicroSIP, добавочный ${settings.sipExtension} · клиент ${destination}. Ответьте в MicroSIP для соединения с клиентом.`,
      });
    } catch (error) {
      timelineRecorded = false;
      log.error("call initiated but ticket timeline update deferred", {
        callId: pending.id,
        ticketId: ticket.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return { call: callDto(initiated), timelineRecorded };
  } catch (error) {
    const message = error instanceof ApplicationError ? error.message : "FreePBX не подтвердил запуск вызова";
    await finishTelephonyCall(pending.id, { status: "failed", error: message });
    await recordCallEvent(ticket.id, "failed", destination, message);
    if (error instanceof ApplicationError) throw error;
    throw new ApplicationError("PRECONDITION_FAILED", message);
  }
}
