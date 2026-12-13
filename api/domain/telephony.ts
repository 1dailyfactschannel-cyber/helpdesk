import { ApplicationError } from "../applicationError";

export interface OriginateActionInput {
  actionId: string;
  operatorExtension: string;
  destination: string;
  dialContext: string;
  callerId?: string;
  callTimeoutSeconds: number;
  ticketId: number;
}

export function normalizeDestination(value: string) {
  const trimmed = value.trim();
  if (!/^\+?[0-9\s()-]+$/.test(trimmed)) {
    throw new ApplicationError("VALIDATION_ERROR", "В заявке указан некорректный номер телефона клиента");
  }
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 3 || digits.length > 20) {
    throw new ApplicationError("VALIDATION_ERROR", "Номер телефона клиента должен содержать от 3 до 20 цифр");
  }
  return `${hasPlus ? "+" : ""}${digits}`;
}

export function buildOriginateAction(input: OriginateActionInput) {
  const fields: Array<[string, string]> = [
    ["Action", "Originate"],
    ["ActionId", input.actionId],
    ["Channel", `PJSIP/${input.operatorExtension}`],
    ["Context", input.dialContext],
    ["Exten", input.destination],
    ["Priority", "1"],
    ["Timeout", String(input.callTimeoutSeconds * 1000)],
    ["Async", "true"],
    ["Account", `helpdesk-${input.ticketId}`],
    ["Variable", `HELPDESK_TICKET_ID=${input.ticketId}`],
  ];
  if (input.callerId) fields.push(["CallerID", input.callerId]);
  return fields;
}

export function serializeAmiAction(fields: Array<[string, string]>) {
  for (const [key, value] of fields) {
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(key) || /[\r\n\0]/.test(value)) {
      throw new ApplicationError("VALIDATION_ERROR", "Недопустимое значение параметра AMI");
    }
  }
  return `${fields.map(([key, value]) => `${key}: ${value}\r\n`).join("")}\r\n`;
}

export function parseAmiMessage(block: string) {
  const result = new Map<string, string>();
  for (const line of block.split(/\r?\n/)) {
    const separator = line.indexOf(":");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (key) result.set(key, value);
  }
  return result;
}

export function cleanProviderMessage(value: unknown, fallback: string) {
  const message = String(value ?? "").replace(/[\r\n\0]+/g, " ").trim();
  return (message || fallback).slice(0, 300);
}
