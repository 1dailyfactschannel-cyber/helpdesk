import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useLocation } from 'react-router';
import {
  BarChart3,
  Bot,
  CheckCircle2,
  ChevronDown,
  Circle,
  CircleAlert,
  Inbox,
  LoaderCircle,
  Plus,
  Settings2,
  Search,
  UsersRound,
  X,
} from 'lucide-react';
import type {
  Channel,
  CreateMessageInput,
  CreateTicketInput,
  NotificationItem,
  Priority,
  Ticket,
  TicketPatch,
  ToastData,
  View,
} from './types';
import { trpc } from './providers/trpc';
import { Field, IconButton, Modal } from './components/Common';
import { cx } from './lib/utils';
import { NotificationCenter } from './components/NotificationCenter';
import { useNewTicketDetector } from './hooks/useNewTicketDetector';
import { useNotificationChannels } from './hooks/useNotificationChannels';
import { TicketWorkspace } from './views/TicketWorkspace';
import { Clients } from './views/Clients';
import { BotBuilder } from './views/BotBuilder';
import { Integrations } from './views/Integrations';
import { Analytics } from './views/Analytics';
import { PublicFormPage } from './views/PublicForm';

const navItems: { id: View; label: string; icon: typeof Inbox }[] = [
  { id: 'tickets', label: 'Заявки', icon: Inbox },
  { id: 'clients', label: 'Клиенты', icon: UsersRound },
  { id: 'bots', label: 'Конструктор ботов', icon: Bot },
  { id: 'channels', label: 'Параметры', icon: Settings2 },
  { id: 'analytics', label: 'Аналитика', icon: BarChart3 },
];

const initialNotifications: NotificationItem[] = [
  { id: 'sla-1842', title: 'Риск нарушения SLA', text: 'Заявка #1842 · осталось 12 минут', time: '2 мин назад', ticketId: 1842, read: false },
  { id: 'call-1839', title: 'Пропущенный звонок', text: 'Елена Орлова · требуется перезвонить', time: '18 мин назад', ticketId: 1839, read: false },
  { id: 'reply-1841', title: 'Новый ответ в Telegram', text: 'Максим Волков · заявка #1841', time: '24 мин назад', ticketId: 1841, read: true },
];

function errorDescription(error: unknown) {
  if (!(error instanceof Error)) return 'Повторите действие или обновите страницу.';
  try {
    const parsed: unknown = JSON.parse(error.message);
    if (Array.isArray(parsed)) {
      const messages = parsed.map((item) => {
        if (!item || typeof item !== 'object' || !('message' in item)) return null;
        return typeof item.message === 'string' ? item.message : null;
      }).filter((message): message is string => Boolean(message));
      if (messages.length > 0) return [...new Set(messages)].join(' ');
    }
  } catch {
    // Regular server and network errors already have a human-readable message.
  }
  return error.message;
}

export default function App() {
  // Публичные страницы форм живут вне рабочего пространства: без сайдбара,
  // общего состояния и фонового опроса заявок.
  const publicFormMatch = useLocation().pathname.match(/^\/forms\/([a-z0-9-]+)\/?$/);
  if (publicFormMatch) return <PublicFormPage slug={publicFormMatch[1]!} />;
  return <WorkspaceApp />;
}

function WorkspaceApp() {
  const [view, setView] = useState<View>('tickets');
  const [activeId, setActiveId] = useState(1842);
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [toast, setToast] = useState<ToastData | null>(null);
  const [notifications, setNotifications] = useState(initialNotifications);
  const [operatorStatus, setOperatorStatus] = useState('Онлайн');
  const toastId = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const utils = trpc.useUtils();
  const { notify, ...notificationChannels } = useNotificationChannels();
  const ticketsQuery = trpc.tickets.list.useQuery(undefined, {
    retry: 1,
    refetchOnWindowFocus: true,
    refetchInterval: 15_000,
    refetchIntervalInBackground: true,
  });
  const updateMutation = trpc.tickets.update.useMutation();
  const messageMutation = trpc.tickets.addMessage.useMutation();
  const createMutation = trpc.tickets.create.useMutation();
  const tickets = ticketsQuery.data ?? [];
  const activeTicket = tickets.find((ticket) => ticket.id === activeId) || tickets[0];
  const unreadNotifications = notifications.filter((item) => !item.read).length;

  const showToast = useCallback((title: string, description?: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, title, description, tone: 'success' });
  }, []);

  const showError = useCallback((title: string, error: unknown) => {
    toastId.current += 1;
    setToast({
      id: toastId.current,
      title,
      description: errorDescription(error),
      tone: 'error',
    });
  }, []);

  const handleNewTickets = useCallback((incoming: Ticket[]) => {
    const items: NotificationItem[] = incoming.map((ticket) => ({
      id: `new-ticket-${ticket.id}`,
      title: `Новая заявка #${ticket.id}`,
      text: `${ticket.customer} · ${ticket.subject}`,
      time: 'только что',
      ticketId: ticket.id,
      read: false,
    }));
    setNotifications((current) => [...items, ...current].slice(0, 30));
    void utils.clients.overview.invalidate();
    notify(incoming, {
      showToast,
      openTicket: (ticketId) => {
        setActiveId(ticketId);
        setView('tickets');
        setNotifications((current) => current.map((item) => item.ticketId === ticketId ? { ...item, read: true } : item));
      },
    });
  }, [notify, showToast, utils]);

  useNewTicketDetector(ticketsQuery.data, handleNewTickets);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.tone === 'error' ? 6500 : 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const isTyping = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if ((event.key === '/' && !isTyping) || (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey))) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  const replaceTicket = (updated: Ticket) => {
    utils.tickets.list.setData(undefined, (current) => current?.map((ticket) => ticket.id === updated.id ? updated : ticket));
    void utils.tickets.activity.invalidate({ id: updated.id });
  };

  const updateTicket = async (id: number, patch: TicketPatch): Promise<boolean> => {
    const current = tickets.find((ticket) => ticket.id === id);
    if (!current) return false;
    try {
      const updated = await updateMutation.mutateAsync({ id, expectedVersion: current.version, patch });
      replaceTicket(updated);
      return true;
    } catch (error) {
      showError('Не удалось сохранить заявку', error);
      if (error instanceof Error && error.message.includes('изменена')) void ticketsQuery.refetch();
      return false;
    }
  };

  const addMessage = async (id: number, message: CreateMessageInput): Promise<boolean> => {
    const current = tickets.find((ticket) => ticket.id === id);
    if (!current) return false;
    try {
      const updated = await messageMutation.mutateAsync({ id, expectedVersion: current.version, message });
      replaceTicket(updated);
      return true;
    } catch (error) {
      showError('Не удалось добавить запись', error);
      if (error instanceof Error && error.message.includes('изменения')) void ticketsQuery.refetch();
      return false;
    }
  };

  const createTicket = async (input: CreateTicketInput): Promise<Ticket | null> => {
    try {
      const created = await createMutation.mutateAsync(input);
      utils.tickets.list.setData(undefined, (current) => [created, ...(current ?? [])]);
      setActiveId(created.id);
      setView('tickets');
      setCreateOpen(false);
      showToast(`Заявка #${created.id} создана`, `${created.customer} · ${created.channel}`);
      return created;
    } catch (error) {
      showError('Не удалось создать заявку', error);
      return null;
    }
  };

  const openTicket = (id: number) => {
    setActiveId(id);
    setView('tickets');
    setNotifications((current) => current.map((item) => item.ticketId === id ? { ...item, read: true } : item));
    if (tickets.find((ticket) => ticket.id === id)?.unread) void updateTicket(id, { unread: 0 });
  };

  const changeView = (next: View) => {
    setView(next);
    if (next === 'tickets') setSearch('');
  };

  return (
    <div className="app-shell">
      <aside className="app-sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          <div><strong>helpdesk</strong><span>рабочее пространство</span></div>
        </div>
        <div className="workspace-label"><span>ОРГАНИЗАЦИЯ</span><strong>Северная розница</strong><small>Основная поддержка</small></div>
        <nav className="main-nav" aria-label="Основная навигация">
          <span className="nav-section-label">ПРОДУКТ</span>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.id} type="button" className={cx('nav-item', view === item.id && 'is-active')} onClick={() => changeView(item.id)}>
                <Icon size={18} strokeWidth={1.8} /><span>{item.label}</span>
                {item.id === 'tickets' && <span className="nav-count">{tickets.filter((ticket) => ticket.status !== 'Решена').length}</span>}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-spacer" />
        <div className="channel-health"><div><span className="live-dot" /><strong>Данные сохраняются</strong></div><p>Заявки · клиенты · сообщения</p><span>Серверная история подключена</span></div>
        <div className="sidebar-user"><span className="avatar avatar-md">АМ</span><div><strong>Алексей Морозов</strong><span>Первая линия</span></div><span className="presence-dot" /></div>
      </aside>

      <div className="app-content">
        <header className="topbar">
          <div className="mobile-brand"><span className="brand-mark small"><i /><i /><i /></span><strong>helpdesk</strong></div>
          <div className="global-search">
            <Search size={17} aria-hidden="true" />
            <input
              ref={searchRef}
              value={search}
              onChange={(event) => { setSearch(event.target.value); setView('tickets'); }}
              placeholder="Поиск заявки, клиента или номера"
              aria-label="Глобальный поиск"
            />
            <kbd>Ctrl K</kbd>
          </div>
          <div className="topbar-actions">
            <label className={cx('operator-status', operatorStatus !== 'Онлайн' && 'is-away')}>
              <Circle size={8} fill="currentColor" />
              <select value={operatorStatus} onChange={(event) => { setOperatorStatus(event.target.value); showToast('Статус оператора изменён', event.target.value); }} aria-label="Статус оператора">
                <option>Онлайн</option><option>Занят</option><option>Перерыв</option>
              </select>
              <ChevronDown size={13} />
            </label>
            <NotificationCenter
              notifications={notifications}
              unreadCount={unreadNotifications}
              onOpenTicket={openTicket}
              onMarkAllRead={() => setNotifications((current) => current.map((item) => ({ ...item, read: true })))}
              {...notificationChannels}
            />
            <button type="button" className="button button-primary create-ticket-button" onClick={() => setCreateOpen(true)}><Plus size={17} />Создать заявку</button>
          </div>
        </header>

        <main className={cx('app-main', view === 'tickets' && 'main-tickets')}>
          <div className="view-transition" key={view}>
            {view === 'tickets' && ticketsQuery.isLoading && (
              <div className="workspace-feedback" role="status"><LoaderCircle className="spin" size={25} /><strong>Загружаем заявки</strong><p>Синхронизируем очередь и переписку с сервером.</p></div>
            )}
            {view === 'tickets' && ticketsQuery.isError && (
              <div className="workspace-feedback is-error" role="alert"><CircleAlert size={28} /><strong>Не удалось загрузить заявки</strong><p>{ticketsQuery.error.message}</p><button type="button" className="button button-secondary" onClick={() => void ticketsQuery.refetch()}>Повторить загрузку</button></div>
            )}
            {view === 'tickets' && ticketsQuery.isSuccess && !activeTicket && (
              <div className="workspace-feedback"><Inbox size={30} /><strong>В очереди пока нет заявок</strong><p>Создайте первое обращение — оно сразу появится в общем списке.</p><button type="button" className="button button-primary" onClick={() => setCreateOpen(true)}><Plus size={16} />Создать заявку</button></div>
            )}
            {view === 'tickets' && activeTicket && <TicketWorkspace tickets={tickets} activeTicket={activeTicket} onSelect={setActiveId} onUpdate={updateTicket} onAddMessage={addMessage} search={search} onSearch={setSearch} showToast={showToast} showError={showError} />}
            {view === 'clients' && <Clients showToast={showToast} showError={showError} />}
            {view === 'bots' && <BotBuilder showToast={showToast} />}
            {view === 'channels' && <Integrations showToast={showToast} showError={showError} />}
            {view === 'analytics' && <Analytics showToast={showToast} />}
          </div>
        </main>
      </div>

      <nav className="mobile-nav" aria-label="Мобильная навигация">
        {navItems.map((item) => { const Icon = item.icon; return <button type="button" key={item.id} className={view === item.id ? 'is-active' : ''} onClick={() => changeView(item.id)}><Icon size={20} /><span>{item.id === 'bots' ? 'Боты' : item.label}</span></button>; })}
      </nav>

      <CreateTicketModal open={createOpen} onOpenChange={setCreateOpen} onCreate={createTicket} />

      {toast && (
        <div className={cx('toast', toast.tone === 'error' && 'is-error')} role={toast.tone === 'error' ? 'alert' : 'status'} key={toast.id}>
          <span className="toast-icon">{toast.tone === 'error' ? <CircleAlert size={19} /> : <CheckCircle2 size={19} />}</span>
          <div><strong>{toast.title}</strong>{toast.description && <span>{toast.description}</span>}</div>
          <IconButton label="Закрыть уведомление" onClick={() => setToast(null)}><X size={16} /></IconButton>
        </div>
      )}
    </div>
  );
}

function CreateTicketModal({ open, onOpenChange, onCreate }: { open: boolean; onOpenChange: (open: boolean) => void; onCreate: (input: CreateTicketInput) => Promise<Ticket | null> }) {
  const [customer, setCustomer] = useState('');
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [channel, setChannel] = useState<Channel>('MAX');
  const [priority, setPriority] = useState<Priority>('Средний');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!customer.trim() || !subject.trim() || !text.trim() || submitting) return;
    setSubmitting(true);
    const created = await onCreate({ customer: customer.trim(), subject: subject.trim(), text: text.trim(), channel, priority });
    setSubmitting(false);
    if (created) {
      setCustomer(''); setSubject(''); setText(''); setChannel('MAX'); setPriority('Средний');
    }
  };

  return (
    <Modal open={open} onOpenChange={(next) => { if (!submitting) onOpenChange(next); }} title="Новая заявка" description="Создайте обращение вручную и сразу назначьте канал для дальнейшей переписки.">
      <form onSubmit={(event) => void submit(event)} className="form-stack create-ticket-form">
        <div className="config-inline-fields"><Field label="Клиент"><input autoFocus required value={customer} onChange={(event) => setCustomer(event.target.value)} placeholder="Имя или организация" /></Field><Field label="Канал"><select aria-label="Канал" value={channel} onChange={(event) => setChannel(event.target.value as Channel)}>{['MAX', 'Telegram', 'Телефония', 'Email', 'Форма'].map((item) => <option key={item}>{item}</option>)}</select></Field></div>
        <Field label="Тема обращения"><input required value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Кратко сформулируйте вопрос" /></Field>
        <Field label="Описание"><textarea required rows={5} value={text} onChange={(event) => setText(event.target.value)} placeholder="Что произошло? Добавьте важный контекст." /></Field>
        <Field label="Приоритет"><select aria-label="Приоритет" value={priority} onChange={(event) => setPriority(event.target.value as Priority)}>{['Критический', 'Высокий', 'Средний', 'Низкий'].map((item) => <option key={item}>{item}</option>)}</select></Field>
        <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={submitting} onClick={() => onOpenChange(false)}>Отмена</button><button type="submit" className="button button-primary" disabled={submitting || !customer.trim() || !subject.trim() || !text.trim()}>{submitting ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}{submitting ? 'Создание…' : 'Создать заявку'}</button></div>
      </form>
    </Modal>
  );
}
