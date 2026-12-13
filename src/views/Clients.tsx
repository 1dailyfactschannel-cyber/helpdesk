import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowRight,
  CircleAlert,
  LoaderCircle,
  Mail,
  Plus,
  Search,
  Trash2,
  UserRound,
  UsersRound,
  Workflow,
} from 'lucide-react';
import type {
  ClientAutomationRule,
  ClientGroup,
  ClientsOverview,
  CreateClientAutomationInput,
  CreateClientGroupInput,
} from '../types';
import { Avatar, Field, IconButton, Modal } from '../components/Common';
import { cx } from '../lib/utils';
import { trpc } from '../providers/trpc';

interface ClientsProps {
  showToast: (title: string, description?: string) => void;
  showError: (title: string, error: unknown) => void;
}

type ClientTab = 'clients' | 'groups' | 'automations';

const activityFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function Toggle({ checked, label, disabled, onChange }: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={cx('switch', checked && 'is-on')} disabled={disabled} onClick={onChange}>
      <span />
    </button>
  );
}

export function Clients({ showToast, showError }: ClientsProps) {
  const utils = trpc.useUtils();
  const overviewQuery = trpc.clients.overview.useQuery(undefined, { refetchOnWindowFocus: true });
  const assignMutation = trpc.clients.assignGroup.useMutation();
  const toggleMutation = trpc.clients.setAutomationEnabled.useMutation();
  const deleteMutation = trpc.clients.deleteAutomation.useMutation();
  const [tab, setTab] = useState<ClientTab>('clients');
  const [search, setSearch] = useState('');
  const [groupOpen, setGroupOpen] = useState(false);
  const [automationOpen, setAutomationOpen] = useState(false);
  const [pendingClientId, setPendingClientId] = useState<number | null>(null);
  const [pendingRuleId, setPendingRuleId] = useState<number | null>(null);

  const overview: ClientsOverview = overviewQuery.data ?? { clients: [], groups: [], automations: [] };
  const filteredClients = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return overview.clients;
    return overview.clients.filter((client) => {
      return [client.name, client.email, client.phone, client.group?.name]
        .some((value) => value?.toLowerCase().includes(query));
    });
  }, [overview.clients, search]);

  const invalidate = () => utils.clients.overview.invalidate();

  const assignGroup = async (contactId: number, groupId: number | null) => {
    setPendingClientId(contactId);
    try {
      await assignMutation.mutateAsync({ contactId, groupId });
      await invalidate();
      showToast('Группа клиента обновлена', groupId === null ? 'Привязка удалена' : 'Назначение сохранено вручную');
    } catch (error) {
      showError('Не удалось изменить группу клиента', error);
    } finally {
      setPendingClientId(null);
    }
  };

  const toggleRule = async (rule: ClientAutomationRule) => {
    setPendingRuleId(rule.id);
    try {
      await toggleMutation.mutateAsync({ id: rule.id, enabled: !rule.enabled });
      await invalidate();
      showToast(rule.enabled ? 'Автоматизация выключена' : 'Автоматизация включена', rule.name);
    } catch (error) {
      showError('Не удалось изменить автоматизацию', error);
    } finally {
      setPendingRuleId(null);
    }
  };

  const deleteRule = async (rule: ClientAutomationRule) => {
    setPendingRuleId(rule.id);
    try {
      await deleteMutation.mutateAsync({ id: rule.id });
      await invalidate();
      showToast('Автоматизация удалена', rule.name);
    } catch (error) {
      showError('Не удалось удалить автоматизацию', error);
    } finally {
      setPendingRuleId(null);
    }
  };

  return (
    <div className="clients-view view-container">
      <header className="view-header">
        <div>
          <div className="view-kicker"><UsersRound size={16} /> Клиентская база</div>
          <h1>Клиенты и группы</h1>
          <p>Контакты, сегменты и автоматическое назначение по домену email</p>
        </div>
        <div className="view-actions">
          <button type="button" className="button button-secondary" onClick={() => setGroupOpen(true)}><Plus size={16} />Новая группа</button>
          <button type="button" className="button button-primary" onClick={() => setAutomationOpen(true)}><Workflow size={16} />Создать автоматизацию</button>
        </div>
      </header>

      <div className="client-summary" aria-label="Сводка клиентской базы">
        <div><strong>{overview.clients.length}</strong><span>клиентов в базе</span></div>
        <div><strong>{overview.groups.length}</strong><span>групп</span></div>
        <div><strong>{overview.automations.filter((rule) => rule.enabled).length}</strong><span>активных автоматизаций</span></div>
        <p><Workflow size={14} />Правила применяются к каждой новой заявке</p>
      </div>

      <div className="clients-toolbar">
        <div className="section-tabs" role="tablist" aria-label="Разделы клиентской базы">
          <button type="button" role="tab" aria-selected={tab === 'clients'} className={tab === 'clients' ? 'is-active' : ''} onClick={() => setTab('clients')}>Клиенты<span>{overview.clients.length}</span></button>
          <button type="button" role="tab" aria-selected={tab === 'groups'} className={tab === 'groups' ? 'is-active' : ''} onClick={() => setTab('groups')}>Группы<span>{overview.groups.length}</span></button>
          <button type="button" role="tab" aria-selected={tab === 'automations'} className={tab === 'automations' ? 'is-active' : ''} onClick={() => setTab('automations')}>Автоматизации<span>{overview.automations.length}</span></button>
        </div>
        {tab === 'clients' && <label className="client-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Имя, email, телефон или группа" aria-label="Поиск клиентов" /></label>}
      </div>

      {overviewQuery.isLoading && <div className="client-feedback" role="status"><LoaderCircle className="spin" size={23} /><strong>Загружаем клиентскую базу</strong></div>}
      {overviewQuery.isError && <div className="client-feedback is-error" role="alert"><CircleAlert size={24} /><strong>Не удалось загрузить клиентов</strong><p>{overviewQuery.error.message}</p><button type="button" className="button button-secondary" onClick={() => void overviewQuery.refetch()}>Повторить</button></div>}

      {overviewQuery.isSuccess && tab === 'clients' && (
        <section className="client-directory" aria-label="Список клиентов">
          <div className="client-table-head"><span>Клиент</span><span>Контакты</span><span>Группа</span><span>Назначение</span><span>Заявки</span><span>Активность</span></div>
          {filteredClients.map((client) => (
            <div className="client-table-row" key={client.id}>
              <div className="client-identity"><Avatar initials={client.initials} size="sm" /><div><strong>{client.name}</strong><span>Клиент #{client.id}</span></div></div>
              <div className="client-contacts"><span><Mail size={12} />{client.email ?? 'Email не указан'}</span><small>{client.phone ?? client.messengerHandle ?? 'Дополнительный контакт не указан'}</small></div>
              <div className="client-group-select">
                {pendingClientId === client.id && <LoaderCircle size={13} className="spin" />}
                <select aria-label={`Группа клиента ${client.name}`} value={client.group?.id ?? ''} disabled={pendingClientId === client.id} onChange={(event) => void assignGroup(client.id, event.target.value ? Number(event.target.value) : null)}>
                  <option value="">Без группы</option>
                  {overview.groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                </select>
              </div>
              <span className={cx('client-assignment-source', client.assignmentSource === 'automation' && 'is-auto')}>
                {client.assignmentSource === 'automation' ? 'Автоматически' : client.assignmentSource === 'manual' ? 'Вручную' : '—'}
              </span>
              <span className="client-ticket-count"><strong>{client.activeTickets}</strong><span>активных · {client.totalTickets} всего</span></span>
              <time className="client-activity" dateTime={client.lastActivityAt ?? undefined}>{client.lastActivityAt ? activityFormatter.format(new Date(client.lastActivityAt)) : 'Нет заявок'}</time>
            </div>
          ))}
          {filteredClients.length === 0 && <div className="client-empty"><UserRound size={25} /><strong>{search ? 'Ничего не найдено' : 'Клиентов пока нет'}</strong><p>{search ? 'Измените запрос или очистите поиск.' : 'Клиенты появятся здесь после создания первой заявки.'}</p>{search && <button type="button" className="button button-secondary" onClick={() => setSearch('')}>Очистить поиск</button>}</div>}
        </section>
      )}

      {overviewQuery.isSuccess && tab === 'groups' && (
        <section className="client-directory" aria-label="Группы клиентов">
          <div className="group-table-head"><span>Группа</span><span>Клиенты</span><span>Автоматизации</span></div>
          {overview.groups.map((group) => (
            <div className="group-table-row" key={group.id}>
              <div><UsersRound size={16} /><span><strong>{group.name}</strong><small>{group.description || 'Описание не добавлено'}</small></span></div>
              <span><strong>{group.memberCount}</strong><small>в группе</small></span>
              <span><strong>{group.ruleCount}</strong><small>правил по домену</small></span>
            </div>
          ))}
          {overview.groups.length === 0 && <div className="client-empty"><UsersRound size={25} /><strong>Создайте первую группу</strong><p>Затем её можно будет назначать клиентам вручную и автоматически.</p><button type="button" className="button button-primary" onClick={() => setGroupOpen(true)}><Plus size={15} />Новая группа</button></div>}
        </section>
      )}

      {overviewQuery.isSuccess && tab === 'automations' && (
        <section className="client-directory" aria-label="Автоматизации назначения групп">
          <div className="automation-table-head"><span>Включено</span><span>Правило и маска домена</span><span>Назначить группу</span><span>Событие</span><span>Действия</span></div>
          {overview.automations.map((rule) => (
            <div className={cx('automation-table-row', !rule.enabled && 'is-disabled')} key={rule.id}>
              <Toggle checked={rule.enabled} label={`${rule.enabled ? 'Выключить' : 'Включить'} автоматизацию ${rule.name}`} disabled={pendingRuleId === rule.id} onChange={() => void toggleRule(rule)} />
              <div className="automation-rule-name"><strong>{rule.name}</strong><code>{rule.domainMask}</code></div>
              <div className="automation-group"><ArrowRight size={14} /><strong>{rule.groupName}</strong></div>
              <span className="automation-trigger">Новая заявка</span>
              <IconButton label={`Удалить автоматизацию ${rule.name}`} disabled={pendingRuleId === rule.id} onClick={() => void deleteRule(rule)}>{pendingRuleId === rule.id ? <LoaderCircle size={15} className="spin" /> : <Trash2 size={15} />}</IconButton>
            </div>
          ))}
          {overview.automations.length === 0 && <div className="client-empty"><Workflow size={25} /><strong>Нет правил назначения</strong><p>Создайте правило с маской домена и группой. Оно сработает при следующей новой заявке.</p><button type="button" className="button button-primary" onClick={() => setAutomationOpen(true)}><Plus size={15} />Создать автоматизацию</button></div>}
          <div className="automation-help"><strong>Как работают маски</strong><span><code>example.com</code> — только этот домен</span><span><code>*.example.com</code> — домен и все поддомены</span><span>При нескольких совпадениях выбирается наиболее точное правило.</span></div>
        </section>
      )}

      <GroupModal open={groupOpen} onOpenChange={setGroupOpen} showToast={showToast} showError={showError} onSaved={invalidate} />
      <AutomationModal open={automationOpen} onOpenChange={setAutomationOpen} groups={overview.groups} showToast={showToast} showError={showError} onSaved={invalidate} />
    </div>
  );
}

function GroupModal({ open, onOpenChange, showToast, showError, onSaved }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  showToast: ClientsProps['showToast'];
  showError: ClientsProps['showError'];
  onSaved: () => Promise<unknown>;
}) {
  const mutation = trpc.clients.createGroup.useMutation();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await mutation.mutateAsync({ name: name.trim(), description: description.trim() || undefined } satisfies CreateClientGroupInput);
      await onSaved();
      showToast('Группа создана', name.trim());
      setName(''); setDescription('');
      onOpenChange(false);
    } catch (error) {
      showError('Не удалось создать группу', error);
    }
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Новая группа клиентов" description="Группу можно назначить вручную в списке клиентов или через автоматизацию по домену.">
      <form className="form-stack" onSubmit={(event) => void submit(event)}>
        <Field label="Название группы"><input autoFocus required minLength={2} maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder="Например, Ключевые клиенты" /></Field>
        <Field label="Описание" hint="Необязательно, до 300 символов"><textarea rows={3} maxLength={300} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Каких клиентов объединяет эта группа" /></Field>
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => onOpenChange(false)}>Отмена</button><button type="submit" className="button button-primary" disabled={mutation.isPending || name.trim().length < 2}>{mutation.isPending ? <LoaderCircle size={16} className="spin" /> : <Plus size={16} />}Создать группу</button></div>
      </form>
    </Modal>
  );
}

function AutomationModal({ open, onOpenChange, groups, showToast, showError, onSaved }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: ClientGroup[];
  showToast: ClientsProps['showToast'];
  showError: ClientsProps['showError'];
  onSaved: () => Promise<unknown>;
}) {
  const mutation = trpc.clients.createAutomation.useMutation();
  const [name, setName] = useState('');
  const [domainMask, setDomainMask] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<number | null>(null);
  const groupId = selectedGroup ?? groups[0]?.id ?? 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const input: CreateClientAutomationInput = { name: name.trim(), domainMask: domainMask.trim(), groupId };
      const created = await mutation.mutateAsync(input);
      await onSaved();
      showToast('Автоматизация создана', `${created.domainMask} → ${groups.find((group) => group.id === groupId)?.name ?? 'группа'}`);
      setName(''); setDomainMask(''); setSelectedGroup(null);
      onOpenChange(false);
    } catch (error) {
      showError('Не удалось создать автоматизацию', error);
    }
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Автоматизация по домену" description="При создании заявки email клиента будет проверен по маске. Подходящий клиент автоматически попадёт в выбранную группу.">
      <form className="form-stack" onSubmit={(event) => void submit(event)}>
        <Field label="Название правила"><input autoFocus required minLength={2} maxLength={160} value={name} onChange={(event) => setName(event.target.value)} placeholder="Например, Клиенты Северной розницы" /></Field>
        <Field label="Маска домена" hint="example.com, *.example.com или *@example.com"><input required value={domainMask} onChange={(event) => setDomainMask(event.target.value)} placeholder="*.example.com" autoCapitalize="none" spellCheck={false} /></Field>
        <Field label="Назначить группу"><select required value={groupId || ''} onChange={(event) => setSelectedGroup(Number(event.target.value))}><option value="" disabled>Выберите группу</option>{groups.map((group) => <option value={group.id} key={group.id}>{group.name}</option>)}</select></Field>
        {groups.length === 0 && <p className="inline-warning">Сначала создайте хотя бы одну группу клиентов.</p>}
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => onOpenChange(false)}>Отмена</button><button type="submit" className="button button-primary" disabled={mutation.isPending || groups.length === 0 || name.trim().length < 2 || !domainMask.trim()}>{mutation.isPending ? <LoaderCircle size={16} className="spin" /> : <Workflow size={16} />}Создать правило</button></div>
      </form>
    </Modal>
  );
}
