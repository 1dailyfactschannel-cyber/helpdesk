import type { Channel, TicketPatch, TicketStatus, WorkMode } from "@contracts/helpdesk";

export function defaultWorkMode(channel: Channel): WorkMode {
  return channel === "Telegram" || channel === "MAX" ? "chat" : "ticket";
}

export function normalizeWorkModeTransition(
  current: { workMode: WorkMode; status: TicketStatus },
  patch: TicketPatch,
): TicketPatch {
  if (
    patch.workMode === "chat"
    && current.workMode === "ticket"
    && current.status === "Ожидает разработки"
    && patch.status === undefined
  ) {
    return { ...patch, status: "В работе" };
  }
  return patch;
}
