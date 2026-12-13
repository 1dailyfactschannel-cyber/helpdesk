export interface TicketIdentity {
  id: number;
}

export interface NewTicketDiff<T extends TicketIdentity> {
  knownIds: Set<number>;
  notifiedIds: Set<number>;
  newTickets: T[];
}

/**
 * Compares two successful queue snapshots. A null baseline is the initial load,
 * so existing tickets never produce a notification storm.
 */
export function diffNewTickets<T extends TicketIdentity>(
  previousIds: ReadonlySet<number> | null,
  tickets: readonly T[],
  previouslyNotifiedIds: ReadonlySet<number>,
): NewTicketDiff<T> {
  const knownIds = new Set(tickets.map((ticket) => ticket.id));
  const notifiedIds = new Set(previouslyNotifiedIds);

  if (previousIds === null) {
    return { knownIds, notifiedIds, newTickets: [] };
  }

  const newTickets = tickets.filter((ticket) => {
    return !previousIds.has(ticket.id) && !notifiedIds.has(ticket.id);
  });

  newTickets.forEach((ticket) => notifiedIds.add(ticket.id));
  return { knownIds, notifiedIds, newTickets };
}
