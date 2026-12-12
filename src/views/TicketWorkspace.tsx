import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BellRing,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Copy,
  Download,
  FileText,
  Filter,
  Mail,
  MessageSquareText,
  Paperclip,
  Phone,
  Search,
  Send,
  Sparkles,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react';
import { groups, operators } from '../data';
import type { Message, Priority, Ticket, TicketStatus } from '../types';
import {
  Avatar,
  BotAvatar,
  ChannelIcon,
  Field,
  IconButton,
  PriorityBadge,
  SlaBadge,
  StatusBadge,
  copyText,
  cx,
  downloadFile,
} from '../components/Common';
import { CallPanel } from '../components/CallPanel';

const responseTemplates = [
  { name: 'Принял в работу', text: 'Здравствуйте! Я принял обращение в работу и уже проверяю детали. Вернусь с ответом в ближайшее время.' },
  { name: 'Нужны детали', text: 'Чтобы быстрее разобраться, уточните, пожалуйста, время последней попытки и пришлите снимок экрана с ошибкой.' },
  { name: 'Проблема решена', text: 'Готово! Мы внесли исправление. Проверьте, пожалуйста, ещё раз и напишите, если проблема сохранится.' },
];

const nowTime = () => new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

interface TicketWorkspaceProps {
  tickets: Ticket[];
  activeTicket: Ticket;
  onSelect: (id: number) => void;
  onUpdate: (id: number, patch: Partial<Ticket>) => void;
  onAddMessage: (id: number, message: Message) => void;
  search: string;
  onSearch: (value: string) => void;
  showToast: (title: string, description?: string) => void;
}

export function TicketWorkspace({
  tickets,
  activeTicket,
  onSelect,
  onUpdate,
  onAddMessage,
  search,
  onSearch,
  showToast,
}: TicketWorkspaceProps) {
  const [tab, setTab] = useState<'all' | 'mine' | 'risk'>('all');
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [sortMode, setSortMode] = useState<'priority' | 'new'>('priority');
  const [composerMode, setComposerMode] = useState<'reply' | 'note'>('reply');
  const [reply, setReply] = useState('');
  const [attachment, setAttachment] = useState('');
  const [callOpen, setCallOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [mobileDetail, setMobileDetail] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const messagesEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setReply('');
    setAttachment('');
    setComposerMode('reply');
  }, [activeTicket.id]);

  useEffect(() => {
    messagesEnd.current?.scrollIntoView({ block: 'end' });
  }, [activeTicket.id, activeTicket.messages.length]);

  const filteredTickets = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return tickets
      .filter((ticket) => tab === 'all' || (tab === 'mine' ? ticket.assignee === 'Алексей Морозов' : ticket.slaMinutes <= 30))
      .filter((ticket) => !urgentOnly || ['Критический', 'Высокий'].includes(ticket.priority))
      .filter((ticket) => !needle || [ticket.subject, ticket.customer, String(ticket.id), ticket.channel]
        .some((value) => value.toLowerCase().includes(needle)))
      .sort((a, b) => sortMode === 'new' ? b.id - a.id : a.slaMinutes - b.slaMinutes);
  }, [tickets, tab, urgentOnly, search, sortMode]);

  const selectTicket = (id: number) => {
    onSelect(id);
    setMobileDetail(true);
    if (tickets.find((ticket) => ticket.id === id)?.unread) onUpdate(id, { unread: 0 });
  };

  const sendMessage = () => {
    const text = reply.trim();
    if (!text) return;
    onAddMessage(activeTicket.id, {
      id: `message-${Date.now()}`,
      kind: composerMode === 'note' ? 'note' : 'operator',
      author: 'Алексей Морозов',
      text,
      time: nowTime(),
      attachment: attachment || undefined,
    });
    if (composerMode === 'reply' && activeTicket.status === 'Новая') onUpdate(activeTicket.id, { status: 'В работе' });
    showToast(composerMode === 'note' ? 'Внутренняя заметка добавлена' : `Ответ подготовлен в ${activeTicket.channel}`, `Заявка #${activeTicket.id} · демонстрационный режим`);
    setReply('');
    setAttachment('');
  };

  const handleCallEnd = (duration: string) => {
    onAddMessage(activeTicket.id, {
      id: `call-${Date.now()}`,
      kind: 'system',
      author: 'Телефония',
      text: `Исходящий звонок завершён · ${duration} · запись добавлена в историю (демо)`,
      time: nowTime(),
    });
    showToast('Звонок завершён', 'Событие добавлено в хронологию заявки');
  };

  return (
    <div className={cx('ticket-workspace', mobileDetail && 'mobile-detail')}>
      <section className="ticket-queue" aria-label="Очередь заявок">
        <div className="queue-heading">
          <div>
            <h1>Заявки <span>{tickets.filter((ticket) => ticket.status !== 'Решена').length}</span></h1>
            <p>Единая очередь всех каналов</p>
          </div>
          <IconButton label="Только высокий приоритет" className={urgentOnly ? 'is-active' : ''} onClick={() => setUrgentOnly((value) => !value)}>
            <Filter size={18} />
          </IconButton>
        </div>
        <div className="queue-search">
          <Search size={16} aria-hidden="true" />
          <input value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Номер, клиент или тема" aria-label="Поиск в очереди" />
          {search && <IconButton label="Очистить поиск" onClick={() => onSearch('')}><X size={15} /></IconButton>}
        </div>
        <div className="queue-tabs" role="tablist" aria-label="Фильтр заявок">
          {([['all', 'Все'], ['mine', 'Мои'], ['risk', 'Риск SLA']] as const).map(([value, label]) => (
            <button key={value} type="button" role="tab" aria-selected={tab === value} className={tab === value ? 'is-active' : ''} onClick={() => setTab(value)}>
              {label}
              {value === 'risk' && <span>{tickets.filter((ticket) => ticket.slaMinutes <= 30).length}</span>}
            </button>
          ))}
        </div>
        <div className="queue-sort">
          <span>{filteredTickets.length} в очереди</span>
          <label>
            <span className="sr-only">Сортировка заявок</span>
            <select value={sortMode} onChange={(event) => setSortMode(event.target.value as 'priority' | 'new')}>
              <option value="priority">Сначала срочные</option>
              <option value="new">Сначала новые</option>
            </select>
            <ChevronDown size={14} aria-hidden="true" />
          </label>
        </div>
        <div className="ticket-list">
          {filteredTickets.map((ticket) => (
            <button key={ticket.id} type="button" className={cx('ticket-list-item', activeTicket.id === ticket.id && 'is-active')} onClick={() => selectTicket(ticket.id)}>
              <span className="ticket-item-top">
                <span className="ticket-channel"><ChannelIcon channel={ticket.channel} /><span>#{ticket.id}</span></span>
                <span className="ticket-time">{ticket.time}</span>
              </span>
              <strong>{ticket.subject}</strong>
              <span className="ticket-preview">{ticket.preview}</span>
              <span className="ticket-customer">{ticket.customer}</span>
              <span className="ticket-item-bottom">
                <SlaBadge minutes={ticket.slaMinutes} />
                {ticket.unread > 0 && <span className="unread-count">{ticket.unread}</span>}
              </span>
            </button>
          ))}
          {filteredTickets.length === 0 && (
            <div className="empty-state">
              <CheckCircle2 size={28} />
              <strong>Заявки не найдены</strong>
              <p>Измените запрос или сбросьте фильтры.</p>
              <button type="button" className="button button-secondary" onClick={() => { onSearch(''); setTab('all'); setUrgentOnly(false); }}>Сбросить фильтры</button>
            </div>
          )}
        </div>
      </section>

      <section className="ticket-conversation" aria-label={`Заявка ${activeTicket.id}`}>
        <header className="conversation-header">
          <IconButton label="Вернуться к очереди" className="mobile-only" onClick={() => setMobileDetail(false)}><ArrowLeft size={19} /></IconButton>
          <div className="conversation-title">
            <div className="conversation-kicker">
              <ChannelIcon channel={activeTicket.channel} label />
              <span>#{activeTicket.id}</span>
              <PriorityBadge priority={activeTicket.priority} />
            </div>
            <h2>{activeTicket.subject}</h2>
          </div>
          <div className="conversation-actions">
            <label className="compact-select status-select">
              <span className="sr-only">Статус заявки</span>
              <StatusBadge status={activeTicket.status} />
              <select value={activeTicket.status} onChange={(event) => { onUpdate(activeTicket.id, { status: event.target.value as TicketStatus }); showToast('Статус обновлён', event.target.value); }}>
                {['Новая', 'В работе', 'Ожидает клиента', 'Решена'].map((status) => <option key={status}>{status}</option>)}
              </select>
              <ChevronDown size={14} />
            </label>
            <IconButton label="Показать карточку клиента" className="context-toggle" onClick={() => setContextOpen(true)}><UserRound size={18} /></IconButton>
            <button type="button" className="button button-secondary call-button" onClick={() => setCallOpen(true)}><Phone size={17} />Позвонить</button>
          </div>
        </header>

        <div className="sla-strip">
          <div className="sla-strip-label"><Clock3 size={16} /><strong>{activeTicket.slaMinutes < 0 ? 'Нарушен срок первого ответа' : 'До первого ответа'}</strong></div>
          <div className="sla-progress" aria-label={`Осталось ${activeTicket.slaMinutes} минут`}>
            <span style={{ width: `${activeTicket.slaMinutes < 0 ? 100 : Math.max(12, Math.min(88, 100 - activeTicket.slaMinutes / 2))}%` }} className={activeTicket.slaMinutes <= 30 ? 'is-warning' : ''} />
          </div>
          <span className={activeTicket.slaMinutes < 0 ? 'text-danger' : ''}>{activeTicket.slaMinutes < 0 ? `просрочка ${Math.abs(activeTicket.slaMinutes)} мин` : `${activeTicket.slaMinutes} мин`}</span>
          <span className="sla-deadline">Решение · сегодня до 16:30</span>
        </div>

        <div className="message-scroll" aria-live="polite">
          <div className="date-separator"><span>Сегодня, 13 декабря</span></div>
          {activeTicket.messages.map((message) => <MessageBubble key={message.id} message={message} />)}
          <div ref={messagesEnd} />
        </div>

        <div className={cx('composer', composerMode === 'note' && 'composer-note')}>
          <div className="composer-topline">
            <div className="composer-tabs" role="tablist" aria-label="Тип записи">
              <button type="button" role="tab" aria-selected={composerMode === 'reply'} className={composerMode === 'reply' ? 'is-active' : ''} onClick={() => setComposerMode('reply')}><MessageSquareText size={15} />Ответ</button>
              <button type="button" role="tab" aria-selected={composerMode === 'note'} className={composerMode === 'note' ? 'is-active' : ''} onClick={() => setComposerMode('note')}><FileText size={15} />Внутренняя заметка</button>
            </div>
            <span className="composer-channel">{composerMode === 'reply' ? <>в <ChannelIcon channel={activeTicket.channel} label /></> : 'видно только сотрудникам'}</span>
          </div>
          <textarea
            value={reply}
            onChange={(event) => setReply(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                sendMessage();
              }
            }}
            placeholder={composerMode === 'reply' ? `Напишите ответ клиенту…` : 'Добавьте контекст для команды…'}
            aria-label={composerMode === 'reply' ? 'Текст ответа' : 'Текст внутренней заметки'}
            rows={3}
          />
          {attachment && (
            <div className="composer-attachment"><Paperclip size={14} /><span>{attachment}</span><IconButton label="Убрать вложение" onClick={() => setAttachment('')}><X size={14} /></IconButton></div>
          )}
          <div className="composer-toolbar">
            <div className="composer-tools">
              <input ref={fileInput} className="sr-only" type="file" onChange={(event) => setAttachment(event.target.files?.[0]?.name || '')} />
              <IconButton label="Прикрепить файл" onClick={() => fileInput.current?.click()}><Paperclip size={18} /></IconButton>
              <label className="template-select" title="Вставить шаблон ответа">
                <Sparkles size={16} />
                <span>Шаблон</span>
                <select value="" onChange={(event) => {
                  const template = responseTemplates.find((item) => item.name === event.target.value);
                  if (template) setReply((current) => current ? `${current}\n${template.text}` : template.text);
                }}>
                  <option value="" disabled>Выбрать</option>
                  {responseTemplates.map((template) => <option key={template.name} value={template.name}>{template.name}</option>)}
                </select>
                <ChevronDown size={13} />
              </label>
            </div>
            <div className="composer-submit">
              <span>Ctrl + Enter</span>
              <button type="button" className={cx('button', composerMode === 'note' ? 'button-note' : 'button-primary')} disabled={!reply.trim()} onClick={sendMessage}>
                {composerMode === 'reply' ? <Send size={16} /> : <FileText size={16} />}
                {composerMode === 'reply' ? 'Отправить' : 'Добавить'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {contextOpen && <button type="button" className="context-backdrop" aria-label="Закрыть карточку клиента" onClick={() => setContextOpen(false)} />}
      <aside className={cx('customer-context', contextOpen && 'is-open')} aria-label="Карточка клиента">
        <div className="context-heading">
          <span>Клиент и детали</span>
          <IconButton label="Закрыть карточку клиента" onClick={() => setContextOpen(false)}><X size={17} /></IconButton>
        </div>
        <div className="customer-profile">
          <Avatar initials={activeTicket.initials} size="lg" />
          <div><h3>{activeTicket.customer}</h3><p>Клиент с марта 2024 года</p></div>
          <span className="customer-score">4,8 <small>CSAT</small></span>
        </div>
        <div className="context-section contact-list">
          <button type="button" className="contact-row" onClick={() => setCallOpen(true)} title="Позвонить клиенту">
            <Phone size={16} /><span>{activeTicket.phone}</span><Phone size={14} className="contact-action" />
          </button>
          <button type="button" className="contact-row" onClick={() => { copyText(activeTicket.email); showToast('Email скопирован'); }} title="Скопировать email">
            <Mail size={16} /><span>{activeTicket.email}</span><Copy size={14} className="contact-action" />
          </button>
          <button type="button" className="contact-row" onClick={() => { copyText(activeTicket.handle); showToast('Контакт скопирован'); }} title="Скопировать контакт мессенджера">
            <ChannelIcon channel={activeTicket.channel} /><span>{activeTicket.handle}</span><Copy size={14} className="contact-action" />
          </button>
        </div>
        <div className="context-section ticket-properties">
          <h3>Параметры заявки</h3>
          <Field label="Ответственный">
            <select value={activeTicket.assignee} onChange={(event) => onUpdate(activeTicket.id, { assignee: event.target.value })}>
              {operators.map((operator) => <option key={operator}>{operator}</option>)}
            </select>
          </Field>
          <Field label="Группа">
            <select value={activeTicket.group} onChange={(event) => onUpdate(activeTicket.id, { group: event.target.value })}>
              {!groups.includes(activeTicket.group) && <option>{activeTicket.group}</option>}
              {groups.map((group) => <option key={group}>{group}</option>)}
            </select>
          </Field>
          <Field label="Приоритет">
            <select value={activeTicket.priority} onChange={(event) => onUpdate(activeTicket.id, { priority: event.target.value as Priority })}>
              {['Критический', 'Высокий', 'Средний', 'Низкий'].map((priority) => <option key={priority}>{priority}</option>)}
            </select>
          </Field>
          <div className="property-static"><UsersRound size={15} /><span>Наблюдатели</span><strong>2</strong></div>
          <div className="tag-list">{activeTicket.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
        </div>
        <div className="context-section customer-history">
          <div className="section-title-row"><h3>История обращений</h3><span>{activeTicket.history.length}</span></div>
          {activeTicket.history.length ? activeTicket.history.map((item) => (
            <div className="history-item" key={item.id}>
              <span>#{item.id}</span><strong>{item.subject}</strong><small>{item.date} · {item.status}</small>
            </div>
          )) : <p className="muted-copy">Предыдущих обращений нет.</p>}
        </div>
        <div className="context-section">
          <button type="button" className="button button-secondary full-width" onClick={() => showToast('Напоминание создано', `Перезвонить клиенту по заявке #${activeTicket.id} через 30 минут`)}><BellRing size={16} />Напомнить о звонке</button>
        </div>
      </aside>

      <CallPanel open={callOpen} onOpenChange={setCallOpen} ticket={activeTicket} onEnd={handleCallEnd} />
    </div>
  );
}

function MessageBubble({ message }: { message: Message }) {
  if (message.kind === 'system') {
    return <div className="system-message"><Clock3 size={14} /><span>{message.text}</span><time>{message.time}</time></div>;
  }
  if (message.kind === 'note') {
    return (
      <article className="note-message">
        <div className="note-message-title"><FileText size={15} /><strong>Внутренняя заметка · {message.author}</strong><time>{message.time}</time></div>
        <p>{message.text}</p>
        {message.attachment && <Attachment name={message.attachment} />}
      </article>
    );
  }
  const isOperator = message.kind === 'operator';
  const initials = message.author.split(' ').map((part) => part[0]).slice(0, 2).join('');
  return (
    <article className={cx('message-row', `message-${message.kind}`)}>
      {message.kind === 'bot' ? <BotAvatar /> : <Avatar initials={isOperator ? 'АМ' : initials} />}
      <div className="message-content">
        <div className="message-meta"><strong>{message.author}</strong><time>{message.time}</time></div>
        <div className="message-bubble">
          <p>{message.text}</p>
          {message.attachment && <Attachment name={message.attachment} />}
        </div>
        {message.kind === 'bot' && <span className="bot-caption">Автоматический сценарий</span>}
      </div>
    </article>
  );
}

function Attachment({ name }: { name: string }) {
  return (
    <button type="button" className="attachment" onClick={() => downloadFile(name, `Демонстрационное вложение: ${name}\nЗаявка Helpdesk-платформы.`)}>
      <span><FileText size={18} /></span>
      <span><strong>{name}</strong><small>Текстовый файл · демо</small></span>
      <Download size={16} />
    </button>
  );
}
