import { useEffect, useRef } from 'react';
import { diffNewTickets } from '../lib/ticketNotificationRules';

interface TicketIdentity {
  id: number;
}

export function useNewTicketDetector<T extends TicketIdentity>(
  tickets: readonly T[] | undefined,
  onNewTickets: (tickets: T[]) => void,
) {
  const knownIds = useRef<ReadonlySet<number> | null>(null);
  const notifiedIds = useRef<ReadonlySet<number>>(new Set());
  const callback = useRef(onNewTickets);

  useEffect(() => {
    callback.current = onNewTickets;
  }, [onNewTickets]);

  useEffect(() => {
    if (!tickets) return;

    const diff = diffNewTickets(knownIds.current, tickets, notifiedIds.current);
    knownIds.current = diff.knownIds;
    notifiedIds.current = diff.notifiedIds;

    if (diff.newTickets.length > 0) {
      callback.current(diff.newTickets);
    }
  }, [tickets]);
}
