import type { CreateMessageInput, CreateTicketInput, TicketPatch } from "@contracts/helpdesk";
import { log } from "../lib/logger";
import {
  addMessageRecord,
  createTicketRecord,
  getWorkspaceTicket,
  listApiTickets,
  listWorkspaceTickets,
  updateTicketRecord,
} from "../queries/tickets";
import { publishWebhookEvent } from "./webhookService";
import { stageChannelDelivery } from "../queries/channels";
import { dispatchChannelDelivery } from "./channelService";
import { listTicketActivity } from "../queries/ticketEvents";

export { getWorkspaceTicket, listApiTickets, listWorkspaceTickets, listTicketActivity };

async function publishAfterCommit(eventId: string | null) {
  if (!eventId) return;
  try {
    await publishWebhookEvent(eventId);
  } catch (error) {
    // The outbox row is already committed with the ticket. The worker will retry
    // publication; the caller must not receive a false failure for a saved ticket.
    log.error("webhook publication deferred", {
      eventId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function createTicket(
  input: CreateTicketInput,
  source: "operator" | "api" | "form",
  options: { attachmentName?: string; formId?: number; formName?: string } = {},
) {
  const { id, eventId } = await createTicketRecord(input, source, options);
  const item = await getWorkspaceTicket(id);
  await publishAfterCommit(eventId);
  return item;
}

export async function updateTicket(
  id: number,
  expectedVersion: number,
  patch: TicketPatch,
  source: "operator" | "api" = "operator",
) {
  const eventId = await updateTicketRecord(id, expectedVersion, patch, {
    actor: source === "api" ? "REST API" : "Алексей Морозов",
  });
  const item = await getWorkspaceTicket(id);
  await publishAfterCommit(eventId);
  return item;
}

export async function addTicketMessage(
  id: number,
  expectedVersion: number,
  input: CreateMessageInput,
) {
  const result = await addMessageRecord(
    id,
    expectedVersion,
    input,
    input.kind === "operator" ? (tx, context) => stageChannelDelivery(tx, { ...context, attachmentIds: input.attachmentIds }) : undefined,
  );
  const item = await getWorkspaceTicket(id);
  await publishAfterCommit(result.eventId);
  if (result.deliveryId) await dispatchChannelDelivery(result.deliveryId);
  return item;
}
