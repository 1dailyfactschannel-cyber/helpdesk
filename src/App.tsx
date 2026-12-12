import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
  BarChart3,
  Bell,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  Inbox,
  Plus,
  RadioTower,
  Search,
  X,
} from 'lucide-react';
import { initialTickets } from './data';
import type { Channel, Message, Priority, Ticket, ToastData, View } from './types';
import { Field, IconButton, Modal, cx } from './components/Common';
import { TicketWorkspace } from './views/TicketWorkspace';
import { BotBuilder } from './views/BotBuilder';
import { Integrations } from './views/Integrations';
import { Analytics } from './views/Analytics';

const navItems: { id: View; label: string; icon: typeof Inbox }[] = [
  { id: 'tickets', label: 'Заявки', icon: Inbox },
  { id: 'bots', label: 'Конструктор ботов', icon: Bot },
  { id: 'channels', label: 'Каналы и API', icon: RadioTower },
  { id: 'analytics', label: 'Аналитика', icon: BarChart3 },
];

const initialNotifications = [
  { id: 1, title: 'Риск нарушения SLA', text: 'Заявка #1842 · осталось 12 минут', time: '2 мин', ticketId: 1842, read: false },
  { id: 2, title: 'Пропущенный звонок', text: 'Елена Орлова · требуется перезвонить', time: '18 мин', ticketId: 1839, read: false },
  { id: 3, title: 'Новый ответ в Telegram', text: 'Максим Волков · заявка #1841', time: '24 мин', ticketId: 1841, read: true },
];

export default function App() {
  const [view, setView] = useState<View>('tickets');
  const [tickets, setTickets] = useState(initialTickets);
  const [activeId, setActiveId] = useState(1842);
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [toast, setToast] = useState<ToastData | null>(null);
  const [notifications, setNotifications] = useState(initialNotifications);
  const [operatorStatus, setOperatorStatus] = useState('Онлайн');
  const toastId = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const activeTicket = tickets.find((ticket) => ticket.id === activeId) || tickets[0];
  const unreadNotifications = notifications.filter((item) => !item.read).length;

  const showToast = useCallback((title: string, description?: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, title, description });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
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

  const updateTicket = (id: number, patch: Partial<Ticket>) => {
    setTickets((current) => current.map((ticket) => ticket.id === id ? { ...ticket, ...patch } : ticket));
  };

  const addMessage = (id: number, message: Message) => {
    setTickets((current) => current.map((ticket) => ticket.id === id ? { ...ticket, messages: [...ticket.messages, message] } : ticket));
  };

  const openTicket = (id: number) => {
    setActiveId(id);
    setView('tickets');
    setNotifications((current) => current.map((item) => item.ticketId === id ? { ...item, read: true } : item));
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
        <div className="channel-health"><div><span className="live-dot" /><strong>Каналы стабильны</strong></div><p>Telegram · MAX · SIP · Почта</p><span>Обновлено только что</span></div>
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
            <Popover.Root>
              <Popover.Trigger asChild>
                <button type="button" className="icon-button notification-button" aria-label={`Уведомления: ${unreadNotifications} непрочитанных`}><Bell size={19} />{unreadNotifications > 0 && <span>{unreadNotifications}</span>}</button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content className="notifications-popover" align="end" sideOffset={10}>
                  <div className="notifications-heading"><div><strong>Уведомления</strong><span>{unreadNotifications} новых</span></div><button type="button" onClick={() => setNotifications((current) => current.map((item) => ({ ...item, read: true })))}><Check size={14} />Прочитать все</button></div>
                  {notifications.map((notification) => (
                    <button type="button" key={notification.id} className={cx('notification-item', !notification.read && 'is-unread')} onClick={() => openTicket(notification.ticketId)}>
                      <span className="notification-dot" /><span><strong>{notification.title}</strong><span>{notification.text}</span><small>{notification.time} назад</small></span>
                    </button>
                  ))}
                  <Popover.Arrow className="popover-arrow" />
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
            <button type="button" className="button button-primary create-ticket-button" onClick={() => setCreateOpen(true)}><Plus size={17} />Создать заявку</button>
          </div>
        </header>

        <main className={cx('app-main', view === 'tickets' && 'main-tickets')}>
          <div className="view-transition" key={view}>
            {view === 'tickets' && <TicketWorkspace tickets={tickets} activeTicket={activeTicket} onSelect={setActiveId} onUpdate={updateTicket} onAddMessage={addMessage} search={search} onSearch={setSearch} showToast={showToast} />}
            {view === 'bots' && <BotBuilder showToast={showToast} />}
            {view === 'channels' && <Integrations showToast={showToast} />}
            {view === 'analytics' && <Analytics showToast={showToast} />}
          </div>
        </main>
      </div>

      <nav className="mobile-nav" aria-label="Мобильная навигация">
        {navItems.map((item) => { const Icon = item.icon; return <button type="button" key={item.id} className={view === item.id ? 'is-active' : ''} onClick={() => changeView(item.id)}><Icon size={20} /><span>{item.id === 'channels' ? 'Каналы' : item.id === 'bots' ? 'Боты' : item.label}</span></button>; })}
      </nav>

      <CreateTicketModal open={createOpen} onOpenChange={setCreateOpen} onCreate={(ticket) => { setTickets((current) => [ticket, ...current]); setActiveId(ticket.id); setView('tickets'); setCreateOpen(false); showToast(`Заявка #${ticket.id} создана`, `${ticket.customer} · ${ticket.channel}`); }} nextId={Math.max(...tickets.map((ticket) => ticket.id)) + 1} />

      {toast && (
        <div className="toast" role="status" key={toast.id}>
          <span className="toast-icon"><CheckCircle2 size={19} /></span>
          <div><strong>{toast.title}</strong>{toast.description && <span>{toast.description}</span>}</div>
          <IconButton label="Закрыть уведомление" onClick={() => setToast(null)}><X size={16} /></IconButton>
        </div>
      )}
    </div>
  );
}

function CreateTicketModal({ open, onOpenChange, onCreate, nextId }: { open: boolean; onOpenChange: (open: boolean) => void; onCreate: (ticket: Ticket) => void; nextId: number }) {
  const [customer, setCustomer] = useState('');
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [channel, setChannel] = useState<Channel>('MAX');
  const [priority, setPriority] = useState<Priority>('Средний');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!customer.trim() || !subject.trim() || !text.trim()) return;
    const initials = customer.trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
    const ticket: Ticket = {
      id: nextId,
      customer: customer.trim(),
      subject: subject.trim(),
      preview: text.trim(),
      initials,
      channel,
      priority,
      status: 'Новая',
      assignee: 'Алексей Морозов',
      group: 'Поддержка продукта',
      slaMinutes: priority === 'Критический' ? 15 : priority === 'Высокий' ? 30 : 120,
      time: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
      unread: 0,
      email: 'Не указан',
      phone: 'Не указан',
      handle: 'Не указан',
      tags: ['Создано оператором'],
      messages: [
        { id: `system-${Date.now()}`, kind: 'system', author: 'Оператор', text: `Заявка создана вручную · канал ${channel}`, time: 'сейчас' },
        { id: `message-${Date.now()}`, kind: 'client', author: customer.trim(), text: text.trim(), time: 'сейчас' },
      ],
      history: [],
    };
    onCreate(ticket);
    setCustomer(''); setSubject(''); setText(''); setChannel('MAX'); setPriority('Средний');
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={`Новая заявка · #${nextId}`} description="Создайте обращение вручную и сразу назначьте канал для дальнейшей переписки.">
      <form onSubmit={submit} className="form-stack create-ticket-form">
        <div className="config-inline-fields"><Field label="Клиент"><input autoFocus required value={customer} onChange={(event) => setCustomer(event.target.value)} placeholder="Имя или организация" /></Field><Field label="Канал"><select value={channel} onChange={(event) => setChannel(event.target.value as Channel)}>{['MAX', 'Telegram', 'Телефония', 'Email', 'Форма'].map((item) => <option key={item}>{item}</option>)}</select></Field></div>
        <Field label="Тема обращения"><input required value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Кратко сформулируйте вопрос" /></Field>
        <Field label="Описание"><textarea required rows={5} value={text} onChange={(event) => setText(event.target.value)} placeholder="Что произошло? Добавьте важный контекст." /></Field>
        <Field label="Приоритет"><select value={priority} onChange={(event) => setPriority(event.target.value as Priority)}>{['Критический', 'Высокий', 'Средний', 'Низкий'].map((item) => <option key={item}>{item}</option>)}</select></Field>
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => onOpenChange(false)}>Отмена</button><button type="submit" className="button button-primary" disabled={!customer.trim() || !subject.trim() || !text.trim()}><Plus size={16} />Создать заявку</button></div>
      </form>
    </Modal>
  );
}
