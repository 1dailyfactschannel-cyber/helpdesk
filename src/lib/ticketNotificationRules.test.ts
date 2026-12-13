import { describe, expect, it } from 'vitest';
import { diffNewTickets } from './ticketNotificationRules';

const ticket = (id: number, subject = `Заявка ${id}`) => ({ id, subject });

describe('diffNewTickets', () => {
  it('uses the initial queue as a silent baseline', () => {
    const result = diffNewTickets(null, [ticket(1), ticket(2)], new Set());

    expect(result.newTickets).toEqual([]);
    expect(result.knownIds).toEqual(new Set([1, 2]));
    expect(result.notifiedIds).toEqual(new Set());
  });

  it('returns only tickets absent from the previous snapshot', () => {
    const result = diffNewTickets(new Set([1, 2]), [ticket(3), ticket(2), ticket(1)], new Set());

    expect(result.newTickets).toEqual([ticket(3)]);
    expect(result.notifiedIds).toEqual(new Set([3]));
  });

  it('does not notify for updates to an existing ticket', () => {
    const result = diffNewTickets(
      new Set([1]),
      [ticket(1, 'Изменённая тема')],
      new Set(),
    );

    expect(result.newTickets).toEqual([]);
  });

  it('deduplicates a ticket already seen in a later snapshot', () => {
    const first = diffNewTickets(new Set([1]), [ticket(2), ticket(1)], new Set());
    const repeated = diffNewTickets(first.knownIds, [ticket(2), ticket(1)], first.notifiedIds);

    expect(first.newTickets).toEqual([ticket(2)]);
    expect(repeated.newTickets).toEqual([]);
  });

  it('does not notify again when an already notified id reappears', () => {
    const result = diffNewTickets(new Set([1]), [ticket(2), ticket(1)], new Set([2]));

    expect(result.newTickets).toEqual([]);
    expect(result.notifiedIds).toEqual(new Set([2]));
  });
});
