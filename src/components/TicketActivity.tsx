import {
  ArrowDownLeft,
  ArrowRightLeft,
  Building2,
  CheckCheck,
  CircleDot,
  CircleAlert,
  Clock3,
  FileText,
  Flag,
  Flame,
  ListChecks,
  LoaderCircle,
  Phone,
  Send,
  Tags,
  UserRound,
  Users,
} from 'lucide-react';
import type { ComponentType } from 'react';
import type { TicketActivityEvent, TicketEventType } from '../types';
import { TICKET_EVENT_TYPE_LABELS } from '../types';

const EVENT_ICONS: Record<TicketEventType, ComponentType<{ size?: number; className?: string }>> = {
  created: Flag,
  status: CircleDot,
  priority: Flame,
  assignee: UserRound,
  department: Building2,
  team: Users,
  work_mode: ArrowRightLeft,
  tags: Tags,
  labels: Tags,
  fields: ListChecks,
  incoming: ArrowDownLeft,
  outgoing: Send,
  note: FileText,
  delivery: CheckCheck,
  call: Phone,
  system: Clock3,
};

const dateFormatter = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
const preciseTimeFormatter = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function dayLabel(iso: string) {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Сегодня';
  if (date.toDateString() === yesterday.toDateString()) return 'Вчера';
  return dateFormatter.format(date);
}

interface TicketActivityProps {
  events: TicketActivityEvent[];
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry: () => void;
}

/** Журнал событий заявки: все действия и перемещения с точностью до секунд. */
export function TicketActivity({ events, isLoading, isError, errorMessage, onRetry }: TicketActivityProps) {
  if (isLoading) {
    return (
      <div className="activity-feedback" role="status">
        <LoaderCircle className="spin" size={22} />
        <p>Загружаем журнал событий…</p>
      </div>
    );
  }
  if (isError) {
    return (
      <div className="activity-feedback is-error" role="alert">
        <CircleAlert size={22} />
        <p>{errorMessage ?? 'Не удалось загрузить журнал событий'}</p>
        <button type="button" className="button button-secondary" onClick={onRetry}>Повторить</button>
      </div>
    );
  }
  if (events.length === 0) {
    return (
      <div className="activity-feedback">
        <Clock3 size={22} />
        <p>Событий пока нет — действия с заявкой появятся здесь автоматически.</p>
      </div>
    );
  }

  const decorated = events.map((event, index) => {
    const day = dayLabel(event.createdAt);
    const showDay = index === 0 || dayLabel(events[index - 1]!.createdAt) !== day;
    return { event, day, showDay };
  });
  return (
    <ol className="activity-timeline" aria-label="История действий с заявкой">
      {decorated.map(({ event, day, showDay }) => {
        const Icon = EVENT_ICONS[event.type] ?? Clock3;
        return (
          <li key={event.id} className="activity-entry">
            {showDay && <div className="activity-day"><span>{day}</span></div>}
            <div className={`activity-item activity-${event.type}`}>
              <span className="activity-icon" aria-hidden="true"><Icon size={15} /></span>
              <div className="activity-body">
                <p>{event.text}</p>
                <div className="activity-meta">
                  <span className="activity-type">{TICKET_EVENT_TYPE_LABELS[event.type] ?? 'Событие'}</span>
                  <span className="activity-actor">{event.actor}</span>
                </div>
              </div>
              <time dateTime={event.createdAt} title={new Date(event.createdAt).toLocaleString('ru-RU')}>
                {preciseTimeFormatter.format(new Date(event.createdAt))}
              </time>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
