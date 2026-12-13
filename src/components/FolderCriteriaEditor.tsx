import { useMemo, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import type { ClientListItem, TicketFolderCriteria } from '../types';
import { CHANNELS, PRIORITIES, TICKET_STATUSES } from '../types';
import { cx } from '../lib/utils';

interface FolderCriteriaEditorProps {
  criteria: TicketFolderCriteria;
  onChange: (next: TicketFolderCriteria) => void;
  clients: ClientListItem[];
  clientsLoading?: boolean;
  assignees: string[];
  tags: string[];
}

function toggleValue<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function ChipGroup<T extends string>({ options, selected, onToggle, ariaLabel }: {
  options: readonly T[];
  selected: readonly T[];
  onToggle: (value: T) => void;
  ariaLabel: string;
}) {
  if (options.length === 0) return <p className="criteria-empty">Вариантов пока нет</p>;
  return (
    <div className="report-chip-cloud" role="group" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          className={cx('report-chip', selected.includes(option) && 'is-active')}
          aria-pressed={selected.includes(option)}
          onClick={() => onToggle(option)}
        >
          {selected.includes(option) && <Check size={11} aria-hidden="true" />}
          {option}
        </button>
      ))}
    </div>
  );
}

/** Презентационный редактор условий папки/фильтра — не знает о tRPC. */
export function FolderCriteriaEditor({
  criteria,
  onChange,
  clients,
  clientsLoading,
  assignees,
  tags,
}: FolderCriteriaEditorProps) {
  const [clientSearch, setClientSearch] = useState('');
  const selectedClients = useMemo(
    () => clients.filter((client) => criteria.clientIds.includes(client.id)),
    [clients, criteria.clientIds],
  );
  const candidates = useMemo(() => {
    const needle = clientSearch.trim().toLowerCase();
    return clients
      .filter((client) => !criteria.clientIds.includes(client.id))
      .filter((client) => !needle
        || client.name.toLowerCase().includes(needle)
        || (client.email ?? '').toLowerCase().includes(needle)
        || (client.phone ?? '').toLowerCase().includes(needle))
      .slice(0, 8);
  }, [clients, criteria.clientIds, clientSearch]);

  const toggleClient = (id: number) => {
    onChange({ ...criteria, clientIds: toggleValue(criteria.clientIds, id) });
  };

  return (
    <div className="criteria-editor">
      <div className="criteria-section">
        <span className="report-control-label">Клиенты</span>
        {selectedClients.length > 0 && (
          <div className="report-chip-cloud criteria-selected" role="group" aria-label="Выбранные клиенты">
            {selectedClients.map((client) => (
              <button key={client.id} type="button" className="report-chip is-active" onClick={() => toggleClient(client.id)} title="Убрать клиента">
                {client.name}
                <X size={11} aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
        <div className="criteria-search">
          <Search size={14} aria-hidden="true" />
          <input
            value={clientSearch}
            onChange={(event) => setClientSearch(event.target.value)}
            placeholder="Найти клиента по имени, email или телефону"
            aria-label="Поиск клиента для фильтра"
          />
        </div>
        {clientsLoading ? (
          <p className="criteria-empty">Загрузка клиентов…</p>
        ) : candidates.length > 0 ? (
          <div className="report-chip-cloud" role="group" aria-label="Добавить клиента">
            {candidates.map((client) => (
              <button key={client.id} type="button" className="report-chip" onClick={() => toggleClient(client.id)}>
                {client.name}
              </button>
            ))}
          </div>
        ) : (
          <p className="criteria-empty">{clientSearch ? 'Клиенты не найдены' : 'Все клиенты уже выбраны'}</p>
        )}
      </div>

      <div className="criteria-section">
        <span className="report-control-label">Каналы</span>
        <ChipGroup
          ariaLabel="Каналы"
          options={CHANNELS}
          selected={criteria.channels}
          onToggle={(channel) => onChange({ ...criteria, channels: toggleValue(criteria.channels, channel) })}
        />
      </div>

      <div className="criteria-section">
        <span className="report-control-label">Статусы</span>
        <ChipGroup
          ariaLabel="Статусы"
          options={TICKET_STATUSES}
          selected={criteria.statuses}
          onToggle={(status) => onChange({ ...criteria, statuses: toggleValue(criteria.statuses, status) })}
        />
      </div>

      <div className="criteria-section">
        <span className="report-control-label">Приоритеты</span>
        <ChipGroup
          ariaLabel="Приоритеты"
          options={PRIORITIES}
          selected={criteria.priorities}
          onToggle={(priority) => onChange({ ...criteria, priorities: toggleValue(criteria.priorities, priority) })}
        />
      </div>

      <div className="criteria-section">
        <span className="report-control-label">Исполнители</span>
        <ChipGroup
          ariaLabel="Исполнители"
          options={assignees}
          selected={criteria.assignees}
          onToggle={(assignee) => onChange({ ...criteria, assignees: toggleValue(criteria.assignees, assignee) })}
        />
      </div>

      <div className="criteria-section">
        <span className="report-control-label">Теги</span>
        <ChipGroup
          ariaLabel="Теги"
          options={tags}
          selected={criteria.tags}
          onToggle={(tag) => onChange({ ...criteria, tags: toggleValue(criteria.tags, tag) })}
        />
      </div>

      <div className="criteria-section">
        <span className="report-control-label">Дополнительно</span>
        <div className="report-chip-cloud" role="group" aria-label="Дополнительные условия">
          <button
            type="button"
            className={cx('report-chip', criteria.unreadOnly && 'is-active')}
            aria-pressed={criteria.unreadOnly}
            onClick={() => onChange({ ...criteria, unreadOnly: !criteria.unreadOnly })}
          >
            {criteria.unreadOnly && <Check size={11} aria-hidden="true" />}
            Только непрочитанные
          </button>
          <button
            type="button"
            className={cx('report-chip', criteria.slaRiskOnly && 'is-active')}
            aria-pressed={criteria.slaRiskOnly}
            onClick={() => onChange({ ...criteria, slaRiskOnly: !criteria.slaRiskOnly })}
          >
            {criteria.slaRiskOnly && <Check size={11} aria-hidden="true" />}
            Риск SLA · до 30 минут
          </button>
        </div>
      </div>
    </div>
  );
}
