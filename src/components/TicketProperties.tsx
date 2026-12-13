import { useState } from 'react';
import {
  Building2,
  CircleAlert,
  LoaderCircle,
  Plus,
  Save,
  Tags,
  X,
} from 'lucide-react';
import type {
  CustomFieldDefinition,
  CustomFieldValue,
  Priority,
  Ticket,
  TicketPatch,
} from '../types';
import { Field } from './Common';
import { cx } from '../lib/utils';
import { trpc } from '../providers/trpc';

interface TicketPropertiesProps {
  ticket: Ticket;
  onUpdate: (id: number, patch: TicketPatch) => Promise<boolean>;
  showToast: (title: string, description?: string) => void;
}

export function TicketProperties({ ticket, onUpdate, showToast }: TicketPropertiesProps) {
  const configurationQuery = trpc.ticketConfiguration.overview.useQuery(undefined, { refetchOnWindowFocus: false });
  const [departmentId, setDepartmentId] = useState(ticket.organization.departmentId);
  const [teamId, setTeamId] = useState(ticket.organization.teamId);
  const [agentId, setAgentId] = useState(ticket.organization.agentId);
  const [priority, setPriority] = useState<Priority>(ticket.priority);
  const [tags, setTags] = useState(ticket.tags);
  const [tagDraft, setTagDraft] = useState('');
  const [labelIds, setLabelIds] = useState(ticket.labels.map((label) => label.id));
  const [customValues, setCustomValues] = useState<Record<number, CustomFieldValue>>(
    () => Object.fromEntries(ticket.customFields.map((item) => [item.fieldId, item.value])),
  );
  const [saving, setSaving] = useState(false);
  const configuration = configurationQuery.data;
  const departments = configuration?.departments ?? [];
  const selectedDepartment = departments.find((department) => department.id === departmentId);
  const teams = selectedDepartment?.teams ?? [];
  const selectedTeam = teams.find((team) => team.id === teamId);
  const agents = selectedTeam?.agents ?? [];
  const visibleFields = (configuration?.fields ?? [])
    .filter((field) => field.enabled)
    .filter((field) => field.scope === 'global' || (departmentId !== null && field.departmentId === departmentId))
    .sort((left, right) => left.position - right.position || left.id - right.id);

  const initialSnapshot = JSON.stringify({
    organization: {
      departmentId: ticket.organization.departmentId,
      teamId: ticket.organization.teamId,
      agentId: ticket.organization.agentId,
    },
    priority: ticket.priority,
    tags: ticket.tags,
    labelIds: ticket.labels.map((label) => label.id).sort((a, b) => a - b),
    customValues: Object.fromEntries(ticket.customFields.map((item) => [item.fieldId, item.value])),
  });
  const currentSnapshot = JSON.stringify({
    organization: { departmentId, teamId, agentId },
    priority,
    tags,
    labelIds: [...labelIds].sort((a, b) => a - b),
    customValues,
  });
  const dirty = initialSnapshot !== currentSnapshot;

  const addTag = () => {
    const value = tagDraft.trim().replace(/\s+/g, ' ');
    if (!value || tags.some((tag) => tag.toLocaleLowerCase('ru-RU') === value.toLocaleLowerCase('ru-RU')) || tags.length >= 12) return;
    setTags((current) => [...current, value]);
    setTagDraft('');
  };

  const save = async () => {
    if (!dirty || saving || !configuration) return;
    setSaving(true);
    const saved = await onUpdate(ticket.id, {
      departmentId,
      teamId,
      agentId,
      priority,
      tags,
      labelIds,
      customFields: visibleFields.map((field) => ({ fieldId: field.id, value: customValues[field.id] ?? null })),
    });
    setSaving(false);
    if (saved) showToast('Параметры заявки сохранены', `Заявка #${ticket.id} · версия ${ticket.version + 1}`);
  };

  return (
    <div className="context-section ticket-properties ticket-properties-extended">
      <div className="section-title-row"><h3>Организация и поля</h3><Building2 size={15} /></div>
      {configurationQuery.isLoading && <div className="properties-feedback" role="status"><LoaderCircle size={16} className="spin" /><span>Загружаем справочники…</span></div>}
      {configurationQuery.isError && <div className="properties-feedback is-error" role="alert"><CircleAlert size={16} /><span>{configurationQuery.error.message}</span><button type="button" onClick={() => void configurationQuery.refetch()}>Повторить</button></div>}
      {configuration && <>
        <Field label="Департамент">
          <select aria-label="Департамент" value={departmentId ?? ''} onChange={(event) => {
            setDepartmentId(event.target.value ? Number(event.target.value) : null);
            setTeamId(null);
            setAgentId(null);
          }}>
            <option value="">Не выбран</option>
            {departments.map((department) => <option key={department.id} value={department.id} disabled={!department.enabled && department.id !== departmentId}>{department.name}{!department.enabled ? ' · неактивен' : ''}</option>)}
          </select>
        </Field>
        <Field label="Отдел">
          <select aria-label="Отдел" value={teamId ?? ''} disabled={!departmentId} onChange={(event) => {
            setTeamId(event.target.value ? Number(event.target.value) : null);
            setAgentId(null);
          }}>
            <option value="">Не выбран</option>
            {teams.map((team) => <option key={team.id} value={team.id} disabled={!team.enabled && team.id !== teamId}>{team.name}{!team.enabled ? ' · неактивен' : ''}</option>)}
          </select>
        </Field>
        <Field label="Исполнитель">
          <select aria-label="Исполнитель" value={agentId ?? ''} disabled={!teamId} onChange={(event) => setAgentId(event.target.value ? Number(event.target.value) : null)}>
            <option value="">Не назначен</option>
            {agents.map((agent) => <option key={agent.id} value={agent.id} disabled={!agent.enabled && agent.id !== agentId}>{agent.name}{!agent.enabled ? ' · неактивен' : ''}</option>)}
          </select>
        </Field>
        <Field label="Приоритет">
          <select aria-label="Приоритет" value={priority} onChange={(event) => setPriority(event.target.value as Priority)}>
            {['Критический', 'Высокий', 'Средний', 'Низкий'].map((item) => <option key={item}>{item}</option>)}
          </select>
        </Field>

        <div className="property-block">
          <div className="property-block-heading"><span>Метки</span><small>{labelIds.length}</small></div>
          <div className="ticket-label-editor">
            {configuration.labels.map((label) => {
              const selected = labelIds.includes(label.id);
              return <button
                type="button"
                key={label.id}
                className={cx('ticket-label', selected && 'is-selected')}
                style={{ '--label-color': label.color } as React.CSSProperties}
                aria-pressed={selected}
                disabled={!label.enabled && !selected}
                title={!label.enabled && !selected ? 'Метка отключена в параметрах' : label.name}
                onClick={() => setLabelIds((current) => selected ? current.filter((id) => id !== label.id) : [...current, label.id])}
              ><i />{label.name}</button>;
            })}
            {configuration.labels.length === 0 && <small className="muted-copy">Создайте метки в разделе «Параметры».</small>}
          </div>
        </div>

        <div className="property-block">
          <div className="property-block-heading"><span>Теги</span><small>{tags.length}/12</small></div>
          <div className="tag-list editable-tag-list">{tags.map((tag) => <span key={tag}>{tag}<button type="button" aria-label={`Удалить тег ${tag}`} onClick={() => setTags((current) => current.filter((item) => item !== tag))}><X size={11} /></button></span>)}</div>
          <div className="tag-input-row"><Tags size={14} /><input
            value={tagDraft}
            maxLength={40}
            aria-label="Новый тег"
            placeholder="Добавить тег"
            onChange={(event) => setTagDraft(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addTag(); } }}
          /><button type="button" aria-label="Добавить тег" disabled={!tagDraft.trim() || tags.length >= 12} onClick={addTag}><Plus size={14} /></button></div>
        </div>

        {visibleFields.length > 0 && <div className="custom-fields-block"><div className="property-block-heading"><span>Дополнительные поля</span><small>{visibleFields.length}</small></div>{visibleFields.map((field) => <CustomFieldEditor
          key={field.id}
          field={field}
          value={customValues[field.id] ?? null}
          onChange={(value) => setCustomValues((current) => ({ ...current, [field.id]: value }))}
        />)}</div>}
        <button type="button" className="button button-primary full-width properties-save" disabled={!dirty || saving} onClick={() => void save()}>{saving ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />}{saving ? 'Сохранение…' : dirty ? 'Сохранить параметры' : 'Все параметры сохранены'}</button>
      </>}
    </div>
  );
}

function CustomFieldEditor({ field, value, onChange }: {
  field: CustomFieldDefinition;
  value: CustomFieldValue;
  onChange: (value: CustomFieldValue) => void;
}) {
  const label = `${field.name}${field.required ? ' *' : ''}`;
  if (field.type === 'textarea') return <Field label={label} hint={field.description || undefined}><textarea rows={3} aria-label={field.name} value={typeof value === 'string' ? value : ''} onChange={(event) => onChange(event.target.value)} /></Field>;
  if (field.type === 'number') return <Field label={label} hint={field.description || undefined}><input type="number" aria-label={field.name} value={typeof value === 'number' ? value : ''} onChange={(event) => onChange(event.target.value === '' ? null : Number(event.target.value))} /></Field>;
  if (field.type === 'date') return <Field label={label} hint={field.description || undefined}><input type="date" aria-label={field.name} value={typeof value === 'string' ? value : ''} onChange={(event) => onChange(event.target.value || null)} /></Field>;
  if (field.type === 'boolean') return <label className="custom-boolean-field"><input type="checkbox" checked={value === true} onChange={(event) => onChange(event.target.checked)} /><span><strong>{label}</strong>{field.description && <small>{field.description}</small>}</span></label>;
  if (field.type === 'single_select') return <Field label={label} hint={field.description || undefined}><select aria-label={field.name} value={typeof value === 'string' ? value : ''} onChange={(event) => onChange(event.target.value || null)}><option value="">Не выбрано</option>{field.options.map((option) => <option key={option}>{option}</option>)}</select></Field>;
  if (field.type === 'multi_select') {
    const selected = Array.isArray(value) ? value : [];
    return <div className="custom-multi-field"><span className="field-label">{label}</span>{field.description && <small>{field.description}</small>}<div>{field.options.map((option) => <label key={option}><input type="checkbox" checked={selected.includes(option)} onChange={(event) => onChange(event.target.checked ? [...selected, option] : selected.filter((item) => item !== option))} /><span>{option}</span></label>)}</div></div>;
  }
  return <Field label={label} hint={field.description || undefined}><input aria-label={field.name} maxLength={500} value={typeof value === 'string' ? value : ''} onChange={(event) => onChange(event.target.value)} /></Field>;
}
