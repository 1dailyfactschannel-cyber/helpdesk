import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  Building2,
  Check,
  CircleAlert,
  Eye,
  EyeOff,
  ListChecks,
  LoaderCircle,
  Plus,
  Save,
  Tags,
  UserRound,
  UsersRound,
} from 'lucide-react';
import type {
  CreateCustomFieldInput,
  CustomFieldDefinition,
  CustomFieldType,
  TicketLabel,
} from '../types';
import { CUSTOM_FIELD_TYPES } from '../types';
import { Field, IconButton, Modal } from '../components/Common';
import { cx } from '../lib/utils';
import { trpc } from '../providers/trpc';

interface SettingsProps {
  showToast: (title: string, description?: string) => void;
  showError: (title: string, error: unknown) => void;
}

function useConfiguration() {
  const utils = trpc.useUtils();
  const query = trpc.ticketConfiguration.overview.useQuery(undefined, { refetchOnWindowFocus: false });
  const invalidate = async () => {
    await utils.ticketConfiguration.overview.invalidate();
    await utils.tickets.list.invalidate();
  };
  return { query, invalidate };
}

function ConfigurationFeedback({ query }: { query: ReturnType<typeof useConfiguration>['query'] }) {
  if (query.isLoading) {
    return <div className="workspace-feedback" role="status"><LoaderCircle className="spin" size={25} /><strong>Загружаем конфигурацию</strong><p>Читаем структуру и правила заявок с сервера.</p></div>;
  }
  if (query.isError) {
    return <div className="workspace-feedback is-error" role="alert"><CircleAlert size={27} /><strong>Не удалось загрузить конфигурацию</strong><p>{query.error.message}</p><button type="button" className="button button-secondary" onClick={() => void query.refetch()}>Повторить</button></div>;
  }
  return null;
}

export function OrganizationSettings({ showToast, showError }: SettingsProps) {
  const { query, invalidate } = useConfiguration();
  const createDepartment = trpc.ticketConfiguration.createDepartment.useMutation();
  const createTeam = trpc.ticketConfiguration.createTeam.useMutation();
  const createAgent = trpc.ticketConfiguration.createAgent.useMutation();
  const setDepartmentEnabled = trpc.ticketConfiguration.setDepartmentEnabled.useMutation();
  const setTeamEnabled = trpc.ticketConfiguration.setTeamEnabled.useMutation();
  const setAgentEnabled = trpc.ticketConfiguration.setAgentEnabled.useMutation();
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<number | null>(null);
  const [selectedTeamId, setSelectedTeamId] = useState<number | null>(null);
  const [modal, setModal] = useState<'department' | 'team' | 'agent' | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [email, setEmail] = useState('');
  const departments = query.data?.departments ?? [];
  const selectedDepartment = departments.find((item) => item.id === selectedDepartmentId) ?? departments[0];
  const teams = selectedDepartment?.teams ?? [];
  const selectedTeam = teams.find((item) => item.id === selectedTeamId) ?? teams[0];
  const agents = selectedTeam?.agents ?? [];
  const saving = createDepartment.isPending || createTeam.isPending || createAgent.isPending;

  const openModal = (kind: NonNullable<typeof modal>) => {
    setModal(kind);
    setName('');
    setDescription('');
    setEmail('');
  };

  const toggle = async (kind: 'department' | 'team' | 'agent', id: number, enabled: boolean) => {
    try {
      if (kind === 'department') await setDepartmentEnabled.mutateAsync({ id, enabled });
      if (kind === 'team') await setTeamEnabled.mutateAsync({ id, enabled });
      if (kind === 'agent') await setAgentEnabled.mutateAsync({ id, enabled });
      await invalidate();
      showToast(enabled ? 'Элемент включён' : 'Элемент отключён', 'Существующие назначения и история сохранены');
    } catch (error) {
      showError('Не удалось изменить оргструктуру', error);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!modal || name.trim().length < 2) return;
    try {
      if (modal === 'department') {
        const created = await createDepartment.mutateAsync({ name: name.trim(), description: description.trim() || undefined });
        setSelectedDepartmentId(created.id);
        setSelectedTeamId(null);
      } else if (modal === 'team' && selectedDepartment) {
        const created = await createTeam.mutateAsync({ departmentId: selectedDepartment.id, name: name.trim(), description: description.trim() || undefined });
        setSelectedTeamId(created.id);
      } else if (modal === 'agent' && selectedTeam) {
        await createAgent.mutateAsync({ teamId: selectedTeam.id, name: name.trim(), email: email.trim() || undefined });
      }
      await invalidate();
      setModal(null);
      showToast(modal === 'department' ? 'Департамент создан' : modal === 'team' ? 'Отдел создан' : 'Исполнитель добавлен', name.trim());
    } catch (error) {
      showError('Не удалось сохранить оргструктуру', error);
    }
  };

  if (query.isLoading || query.isError) return <ConfigurationFeedback query={query} />;
  return (
    <div className="configuration-settings">
      <section className="configuration-intro">
        <div><Building2 size={21} /><div><h2>Департамент → отдел → исполнитель</h2><p>Единая иерархия для назначения заявок. Отключённые элементы остаются в истории, но недоступны для новых назначений.</p></div></div>
      </section>
      <div className="organization-grid">
        <OrganizationColumn
          title="Департаменты"
          icon={<Building2 size={17} />}
          count={departments.length}
          onAdd={() => openModal('department')}
          empty="Создайте первый департамент"
        >
          {departments.map((department) => (
            <div className={cx('organization-row', selectedDepartment?.id === department.id && 'is-selected', !department.enabled && 'is-disabled')} key={department.id}>
              <button type="button" className="organization-select" onClick={() => { setSelectedDepartmentId(department.id); setSelectedTeamId(null); }}>
                <strong>{department.name}</strong><small>{department.description || 'Без описания'} · {department.teams.length} отд.</small>
              </button>
              <IconButton label={department.enabled ? `Отключить департамент ${department.name}` : `Включить департамент ${department.name}`} onClick={() => void toggle('department', department.id, !department.enabled)}>{department.enabled ? <Eye size={15} /> : <EyeOff size={15} />}</IconButton>
            </div>
          ))}
        </OrganizationColumn>
        <OrganizationColumn
          title={selectedDepartment ? `Отделы · ${selectedDepartment.name}` : 'Отделы'}
          icon={<UsersRound size={17} />}
          count={teams.length}
          onAdd={() => selectedDepartment && openModal('team')}
          addDisabled={!selectedDepartment}
          empty={selectedDepartment ? 'В департаменте пока нет отделов' : 'Сначала выберите департамент'}
        >
          {teams.map((team) => (
            <div className={cx('organization-row', selectedTeam?.id === team.id && 'is-selected', !team.enabled && 'is-disabled')} key={team.id}>
              <button type="button" className="organization-select" onClick={() => setSelectedTeamId(team.id)}>
                <strong>{team.name}</strong><small>{team.description || 'Без описания'} · {team.agents.length} исп.</small>
              </button>
              <IconButton label={team.enabled ? `Отключить отдел ${team.name}` : `Включить отдел ${team.name}`} onClick={() => void toggle('team', team.id, !team.enabled)}>{team.enabled ? <Eye size={15} /> : <EyeOff size={15} />}</IconButton>
            </div>
          ))}
        </OrganizationColumn>
        <OrganizationColumn
          title={selectedTeam ? `Исполнители · ${selectedTeam.name}` : 'Исполнители'}
          icon={<UserRound size={17} />}
          count={agents.length}
          onAdd={() => selectedTeam && openModal('agent')}
          addDisabled={!selectedTeam}
          empty={selectedTeam ? 'Добавьте исполнителя в отдел' : 'Сначала выберите отдел'}
        >
          {agents.map((agent) => (
            <div className={cx('organization-row', !agent.enabled && 'is-disabled')} key={agent.id}>
              <div className="organization-select"><strong>{agent.name}</strong><small>{agent.email || 'Email не указан'}</small></div>
              <IconButton label={agent.enabled ? `Отключить исполнителя ${agent.name}` : `Включить исполнителя ${agent.name}`} onClick={() => void toggle('agent', agent.id, !agent.enabled)}>{agent.enabled ? <Eye size={15} /> : <EyeOff size={15} />}</IconButton>
            </div>
          ))}
        </OrganizationColumn>
      </div>
      <Modal open={modal !== null} onOpenChange={(open) => { if (!open && !saving) setModal(null); }} title={modal === 'department' ? 'Новый департамент' : modal === 'team' ? 'Новый отдел' : 'Новый исполнитель'} description={modal === 'department' ? 'Верхний уровень оргструктуры.' : modal === 'team' ? `Отдел будет создан в департаменте «${selectedDepartment?.name ?? ''}».` : `Исполнитель будет добавлен в отдел «${selectedTeam?.name ?? ''}».`}>
        <form className="form-stack" onSubmit={(event) => void submit(event)}>
          <Field label={modal === 'agent' ? 'Имя и фамилия' : 'Название'}><input autoFocus required minLength={2} maxLength={160} value={name} onChange={(event) => setName(event.target.value)} placeholder={modal === 'department' ? 'Например, Клиентский сервис' : modal === 'team' ? 'Например, Вторая линия' : 'Иван Петров'} /></Field>
          {modal === 'agent' ? <Field label="Email" hint="Необязательно; используется как служебный контакт"><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="ivan@company.ru" /></Field> : <Field label="Описание"><textarea rows={3} maxLength={300} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Зона ответственности" /></Field>}
          <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={saving} onClick={() => setModal(null)}>Отмена</button><button type="submit" className="button button-primary" disabled={saving || name.trim().length < 2}>{saving ? <LoaderCircle size={16} className="spin" /> : <Plus size={16} />}Создать</button></div>
        </form>
      </Modal>
    </div>
  );
}

function OrganizationColumn({ title, icon, count, onAdd, addDisabled, empty, children }: {
  title: string;
  icon: React.ReactNode;
  count: number;
  onAdd: () => void;
  addDisabled?: boolean;
  empty: string;
  children: React.ReactNode;
}) {
  return <section className="organization-column"><div className="configuration-panel-heading"><div>{icon}<div><h3>{title}</h3><p>{count} элементов</p></div></div><IconButton label={`Добавить: ${title}`} disabled={addDisabled} onClick={onAdd}><Plus size={17} /></IconButton></div><div className="organization-list">{children}{count === 0 && <div className="configuration-empty">{empty}</div>}</div></section>;
}

const fieldTypeLabels: Record<CustomFieldType, string> = {
  text: 'Текст',
  textarea: 'Многострочный текст',
  number: 'Число',
  date: 'Дата',
  single_select: 'Одиночный список',
  multi_select: 'Множественный список',
  boolean: 'Переключатель',
};

type FieldDraft = CreateCustomFieldInput & { position: number };
const emptyField: FieldDraft = {
  key: '', name: '', description: '', type: 'text', scope: 'global', departmentId: null,
  required: false, options: [], position: 0,
};

export function CustomFieldsSettings({ showToast, showError }: SettingsProps) {
  const { query, invalidate } = useConfiguration();
  const createMutation = trpc.ticketConfiguration.createField.useMutation();
  const updateMutation = trpc.ticketConfiguration.updateField.useMutation();
  const setEnabledMutation = trpc.ticketConfiguration.setFieldEnabled.useMutation();
  const [editing, setEditing] = useState<CustomFieldDefinition | null>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<FieldDraft>(emptyField);
  const [optionsText, setOptionsText] = useState('');
  const fields = query.data?.fields ?? [];
  const departments = query.data?.departments ?? [];
  const saving = createMutation.isPending || updateMutation.isPending;
  const listType = draft.type === 'single_select' || draft.type === 'multi_select';

  const openCreate = () => {
    setEditing(null);
    setDraft({ ...emptyField, position: Math.max(0, ...fields.map((field) => field.position)) + 10 });
    setOptionsText('');
    setOpen(true);
  };
  const openEdit = (field: CustomFieldDefinition) => {
    setEditing(field);
    setDraft({
      key: field.key, name: field.name, description: field.description, type: field.type,
      scope: field.scope, departmentId: field.departmentId, required: field.required,
      options: field.options, position: field.position,
    });
    setOptionsText(field.options.join('\n'));
    setOpen(true);
  };
  const update = <K extends keyof FieldDraft>(key: K, value: FieldDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const options = optionsText.split('\n').map((item) => item.trim()).filter(Boolean);
    try {
      if (editing) {
        await updateMutation.mutateAsync({
          id: editing.id, expectedVersion: editing.version, name: draft.name.trim(), description: draft.description?.trim(),
          type: editing.type, scope: draft.scope, departmentId: draft.scope === 'department' ? draft.departmentId : null,
          required: draft.required, options, position: draft.position,
        });
      } else {
        await createMutation.mutateAsync({
          key: draft.key.trim(), name: draft.name.trim(), description: draft.description?.trim(), type: draft.type,
          scope: draft.scope, departmentId: draft.scope === 'department' ? draft.departmentId : null,
          required: draft.required, options,
        });
      }
      await invalidate();
      setOpen(false);
      showToast(editing ? 'Поле обновлено' : 'Поле создано', draft.name.trim());
    } catch (error) {
      showError('Не удалось сохранить поле', error);
      if (error instanceof Error && error.message.includes('другой сессии')) await query.refetch();
    }
  };

  const toggle = async (field: CustomFieldDefinition) => {
    try {
      await setEnabledMutation.mutateAsync({ id: field.id, enabled: !field.enabled });
      await invalidate();
      showToast(field.enabled ? 'Поле скрыто из новых форм' : 'Поле включено', 'Сохранённые значения не удалены');
    } catch (error) {
      showError('Не удалось изменить поле', error);
    }
  };

  if (query.isLoading || query.isError) return <ConfigurationFeedback query={query} />;
  return (
    <div className="configuration-settings">
      <section className="configuration-intro"><div><ListChecks size={21} /><div><h2>Поля заявок</h2><p>Глобальные поля доступны всем заявкам, департаментские — только после выбора соответствующего департамента. Тип и ключ после создания неизменны, чтобы не исказить сохранённые значения.</p></div></div><button type="button" className="button button-primary" onClick={openCreate}><Plus size={16} />Новое поле</button></section>
      <section className="configuration-table-panel">
        <div className="configuration-table-head"><span>Поле</span><span>Тип</span><span>Область</span><span>Правила</span><span /></div>
        {fields.map((field) => <div className={cx('configuration-table-row', !field.enabled && 'is-disabled')} key={field.id}>
          <div><strong>{field.name}</strong><small><code>{field.key}</code> · {field.description || 'Без описания'}</small></div>
          <span>{fieldTypeLabels[field.type]}</span>
          <span>{field.scope === 'global' ? 'Все заявки' : field.departmentName ?? 'Департамент недоступен'}</span>
          <span>{field.required ? 'Обязательное' : 'Необязательное'} · порядок {field.position}</span>
          <div className="configuration-row-actions"><button type="button" className="button button-secondary button-small" onClick={() => openEdit(field)}>Изменить</button><IconButton label={field.enabled ? `Отключить поле ${field.name}` : `Включить поле ${field.name}`} onClick={() => void toggle(field)}>{field.enabled ? <Eye size={16} /> : <EyeOff size={16} />}</IconButton></div>
        </div>)}
        {fields.length === 0 && <div className="empty-state"><ListChecks size={26} /><strong>Полей пока нет</strong><p>Создайте первое настраиваемое поле заявки.</p></div>}
      </section>
      <Modal open={open} onOpenChange={(next) => { if (!saving) setOpen(next); }} title={editing ? `Поле «${editing.name}»` : 'Новое поле заявки'} description="Сервер проверит тип значения, область видимости и обязательность при каждом сохранении заявки.">
        <form className="form-stack" onSubmit={(event) => void submit(event)}>
          <div className="config-inline-fields"><Field label="Название"><input autoFocus required minLength={2} maxLength={120} value={draft.name} onChange={(event) => update('name', event.target.value)} /></Field><Field label="Ключ" hint={editing ? 'Ключ неизменен' : 'Например, release_version'}><input required disabled={Boolean(editing)} value={draft.key} onChange={(event) => update('key', event.target.value)} pattern="[a-z][a-z0-9_]{1,79}" /></Field></div>
          <Field label="Описание"><input maxLength={300} value={draft.description} onChange={(event) => update('description', event.target.value)} /></Field>
          <div className="config-inline-fields"><Field label="Тип"><select disabled={Boolean(editing)} value={draft.type} onChange={(event) => update('type', event.target.value as CustomFieldType)}>{CUSTOM_FIELD_TYPES.map((type) => <option value={type} key={type}>{fieldTypeLabels[type]}</option>)}</select></Field><Field label="Порядок"><input type="number" min={0} max={100000} value={draft.position} disabled={!editing} onChange={(event) => update('position', Number(event.target.value))} /></Field></div>
          <div className="config-inline-fields"><Field label="Область видимости"><select value={draft.scope} onChange={(event) => { const scope = event.target.value as FieldDraft['scope']; setDraft((current) => ({ ...current, scope, departmentId: scope === 'global' ? null : current.departmentId ?? departments[0]?.id ?? null })); }}><option value="global">Все департаменты</option><option value="department">Один департамент</option></select></Field>{draft.scope === 'department' && <Field label="Департамент"><select required value={draft.departmentId ?? ''} onChange={(event) => update('departmentId', Number(event.target.value))}><option value="" disabled>Выберите</option>{departments.map((department) => <option value={department.id} key={department.id}>{department.name}</option>)}</select></Field>}</div>
          {listType && <Field label="Варианты списка" hint="Один вариант на строку, минимум два"><textarea required rows={5} value={optionsText} onChange={(event) => setOptionsText(event.target.value)} placeholder={'Первый вариант\nВторой вариант'} /></Field>}
          <label className="required-check"><input type="checkbox" checked={draft.required} onChange={(event) => update('required', event.target.checked)} /><span>Обязательное при редактировании заявки</span></label>
          <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={saving} onClick={() => setOpen(false)}>Отмена</button><button type="submit" className="button button-primary" disabled={saving || draft.name.trim().length < 2 || (!editing && !draft.key.trim()) || (draft.scope === 'department' && !draft.departmentId)}>{saving ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />}Сохранить</button></div>
        </form>
      </Modal>
    </div>
  );
}

const labelColors = ['#2563EB', '#7C3AED', '#D97706', '#DC2626', '#059669', '#64748B'];

export function LabelsSettings({ showToast, showError }: SettingsProps) {
  const { query, invalidate } = useConfiguration();
  const createMutation = trpc.ticketConfiguration.createLabel.useMutation();
  const setEnabledMutation = trpc.ticketConfiguration.setLabelEnabled.useMutation();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState(labelColors[0]);
  const labels = query.data?.labels ?? [];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await createMutation.mutateAsync({ name: name.trim(), color });
      await invalidate();
      setOpen(false);
      showToast('Метка создана', name.trim());
      setName('');
    } catch (error) {
      showError('Не удалось создать метку', error);
    }
  };
  const toggle = async (label: TicketLabel) => {
    try {
      await setEnabledMutation.mutateAsync({ id: label.id, enabled: !label.enabled });
      await invalidate();
      showToast(label.enabled ? 'Метка отключена' : 'Метка включена', 'Связи с существующими заявками сохранены');
    } catch (error) {
      showError('Не удалось изменить метку', error);
    }
  };

  if (query.isLoading || query.isError) return <ConfigurationFeedback query={query} />;
  return <div className="configuration-settings"><section className="configuration-intro"><div><Tags size={21} /><div><h2>Цветные метки</h2><p>Метки дополняют свободные теги: у них единый справочник, цвет и статус. Отключение не удаляет прошлые назначения.</p></div></div><button type="button" className="button button-primary" onClick={() => setOpen(true)}><Plus size={16} />Новая метка</button></section><div className="label-settings-grid">{labels.map((label) => <article className={cx('label-settings-card', !label.enabled && 'is-disabled')} key={label.id}><span className="ticket-label" style={{ '--label-color': label.color } as React.CSSProperties}><i />{label.name}</span><small>{label.enabled ? 'Доступна для назначения' : 'Только в истории заявок'}</small><button type="button" className="button button-secondary button-small" onClick={() => void toggle(label)}>{label.enabled ? <EyeOff size={15} /> : <Eye size={15} />}{label.enabled ? 'Отключить' : 'Включить'}</button></article>)}{labels.length === 0 && <div className="empty-state"><Tags size={26} /><strong>Меток пока нет</strong><p>Создайте первую цветную метку.</p></div>}</div><Modal open={open} onOpenChange={setOpen} title="Новая метка" description="Название должно быть уникальным, цвет используется в карточке заявки."><form className="form-stack" onSubmit={(event) => void submit(event)}><Field label="Название"><input autoFocus required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="Например, Ожидает релиз" /></Field><div className="label-color-picker"><span className="field-label">Цвет</span><div>{labelColors.map((item) => <button key={item} type="button" aria-label={`Выбрать цвет ${item}`} aria-pressed={color === item} style={{ background: item }} onClick={() => setColor(item)}>{color === item && <Check size={16} />}</button>)}</div></div><div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => setOpen(false)}>Отмена</button><button type="submit" className="button button-primary" disabled={createMutation.isPending || name.trim().length < 2}>{createMutation.isPending ? <LoaderCircle size={16} className="spin" /> : <Plus size={16} />}Создать</button></div></form></Modal></div>;
}
