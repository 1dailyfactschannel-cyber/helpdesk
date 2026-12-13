import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRightLeft,
  BellRing,
  CheckCircle2,
  ClipboardList,
  ChevronDown,
  Clock3,
  Copy,
  Download,
  FileText,
  Filter,
  History,
  LoaderCircle,
  Mail,
  MessageSquareText,
  MessagesSquare,
  Paperclip,
  Phone,
  Search,
  Send,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import type { CreateMessageInput, Message, Ticket, TicketAttachment, TicketFolderCriteria, TicketPatch, TicketStatus, WorkMode } from '../types';
import { ATTACHMENT_MAX_BYTES, EMPTY_FOLDER_CRITERIA } from '../types';
import { uploadTicketFile } from '../lib/attachments';
import { trpc } from '../providers/trpc';
import {
  Avatar,
  BotAvatar,
  ChannelIcon,
  IconButton,
  PriorityBadge,
  SlaBadge,
  StatusBadge,
} from '../components/Common';
import { copyText, cx, downloadFile, formatFileSize } from '../lib/utils';
import { CallPanel } from '../components/CallPanel';
import { TicketActivity } from '../components/TicketActivity';
import { TicketFolders } from '../components/TicketFolders';
import { TicketProperties } from '../components/TicketProperties';
import { countActiveCriteria, matchesFolderCriteria } from '../lib/folderCriteria';

const responseTemplates = [
  { name: 'Принял в работу', text: 'Здравствуйте! Я принял обращение в работу и уже проверяю детали. Вернусь с ответом в ближайшее время.' },
  { name: 'Нужны детали', text: 'Чтобы быстрее разобраться, уточните, пожалуйста, время последней попытки и пришлите снимок экрана с ошибкой.' },
  { name: 'Проблема решена', text: 'Готово! Мы внесли исправление. Проверьте, пожалуйста, ещё раз и напишите, если проблема сохранится.' },
];

interface TicketWorkspaceProps {
  tickets: Ticket[];
  activeTicket: Ticket;
  onSelect: (id: number) => void;
  onUpdate: (id: number, patch: TicketPatch) => Promise<boolean>;
  onAddMessage: (id: number, message: CreateMessageInput) => Promise<boolean>;
  search: string;
  onSearch: (value: string) => void;
  showToast: (title: string, description?: string) => void;
  showError: (title: string, error: unknown) => void;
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
  showError,
}: TicketWorkspaceProps) {
  const [workMode, setWorkMode] = useState<WorkMode>(activeTicket.workMode);
  const [tab, setTab] = useState<'all' | 'mine' | 'risk' | 'development' | 'unread'>('all');
  const [adHocCriteria, setAdHocCriteria] = useState<TicketFolderCriteria>(EMPTY_FOLDER_CRITERIA);
  const [activeFolder, setActiveFolder] = useState<{ id: number; criteria: TicketFolderCriteria } | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortMode, setSortMode] = useState<'priority' | 'new' | 'activity' | 'unread'>(activeTicket.workMode === 'chat' ? 'activity' : 'priority');
  const [modeSaving, setModeSaving] = useState(false);
  const [composerMode, setComposerMode] = useState<'reply' | 'note'>('reply');
  const [reply, setReply] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [sendingLabel, setSendingLabel] = useState('Сохранение…');
  const [callOpen, setCallOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [mobileDetail, setMobileDetail] = useState(false);
  const [conversationTab, setConversationTab] = useState<'chat' | 'activity'>('chat');
  const fileInput = useRef<HTMLInputElement>(null);
  const messagesEnd = useRef<HTMLDivElement>(null);
  const activityQuery = trpc.tickets.activity.useQuery(
    { id: activeTicket.id },
    { refetchInterval: 15_000, retry: 1 },
  );

  useEffect(() => {
    setConversationTab('chat');
  }, [activeTicket.id]);

  useEffect(() => {
    setReply('');
    setAttachment(null);
    setComposerMode('reply');
  }, [activeTicket.id]);

  useEffect(() => {
    setWorkMode(activeTicket.workMode);
    setTab('all');
    setSortMode(activeTicket.workMode === 'chat' ? 'activity' : 'priority');
  }, [activeTicket.id, activeTicket.workMode]);

  useEffect(() => {
    messagesEnd.current?.scrollIntoView({ block: 'end' });
  }, [activeTicket.id, activeTicket.messages.length]);

  const modeTickets = useMemo(() => tickets.filter((ticket) => ticket.workMode === workMode), [tickets, workMode]);
  const adHocCount = countActiveCriteria(adHocCriteria);
  const filteredTickets = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return modeTickets
      .filter((ticket) => {
        if (tab === 'mine') return ticket.assignee === 'Алексей Морозов';
        if (tab === 'risk') return ticket.status !== 'Решена' && ticket.slaMinutes <= 30;
        if (tab === 'development') return ticket.status === 'Ожидает разработки';
        if (tab === 'unread') return ticket.unread > 0;
        return true;
      })
      .filter((ticket) => !activeFolder || matchesFolderCriteria(ticket, activeFolder.criteria))
      .filter((ticket) => adHocCount === 0 || matchesFolderCriteria(ticket, adHocCriteria))
      .filter((ticket) => !needle || [ticket.subject, ticket.customer, ticket.preview, String(ticket.id), ticket.channel]
        .some((value) => value.toLowerCase().includes(needle)))
      .sort((a, b) => {
        if (workMode === 'chat') {
          const activity = new Date(b.lastActivityAt).getTime() - new Date(a.lastActivityAt).getTime();
          return sortMode === 'unread' ? (b.unread - a.unread) || activity : activity;
        }
        if (sortMode === 'new') return b.id - a.id;
        const resolved = Number(a.status === 'Решена') - Number(b.status === 'Решена');
        return resolved || a.slaMinutes - b.slaMinutes;
      });
  }, [modeTickets, tab, activeFolder, adHocCriteria, adHocCount, search, sortMode, workMode]);

  const changeWorkspaceMode = (nextMode: WorkMode) => {
    if (nextMode === workMode) return;
    setWorkMode(nextMode);
    setTab('all');
    setSortMode(nextMode === 'chat' ? 'activity' : 'priority');
    setMobileDetail(false);
    const nextTicket = tickets
      .filter((ticket) => ticket.workMode === nextMode)
      .sort((a, b) => new Date(b.lastActivityAt).getTime() - new Date(a.lastActivityAt).getTime())[0];
    if (nextTicket) onSelect(nextTicket.id);
  };

  const changeActiveWorkMode = async () => {
    const nextMode: WorkMode = activeTicket.workMode === 'chat' ? 'ticket' : 'chat';
    if (modeSaving) return;
    setModeSaving(true);
    const saved = await onUpdate(activeTicket.id, { workMode: nextMode });
    setModeSaving(false);
    if (!saved) return;
    setWorkMode(nextMode);
    setTab('all');
    setSortMode(nextMode === 'chat' ? 'activity' : 'priority');
    showToast(
      nextMode === 'chat' ? 'Обращение перенесено в чаты' : 'Создана длинная заявка',
      nextMode === 'chat' ? 'Лента отсортирует его по последней активности' : 'Теперь доступны контроль разработки, приоритета и SLA',
    );
  };

  const selectTicket = (id: number) => {
    onSelect(id);
    setMobileDetail(true);
    if (tickets.find((ticket) => ticket.id === id)?.unread) void onUpdate(id, { unread: 0 });
  };

  const sendMessage = async () => {
    const text = reply.trim();
    if ((!text && !attachment) || sending) return;
    setSending(true);
    try {
      let attachmentIds: number[] | undefined;
      if (attachment) {
        setSendingLabel('Загрузка файла…');
        const uploaded = await uploadTicketFile(activeTicket.id, attachment);
        attachmentIds = [uploaded.id];
      }
      setSendingLabel('Сохранение…');
      const saved = await onAddMessage(activeTicket.id, {
        kind: composerMode === 'note' ? 'note' : 'operator',
        text: text || `Файл: ${attachment?.name ?? 'вложение'}`,
        attachmentIds,
      });
      if (!saved) return;
      showToast(
        composerMode === 'note' ? 'Внутренняя заметка добавлена' : 'Ответ сохранён в переписке',
        composerMode === 'note' ? `Заявка #${activeTicket.id}` : ['Telegram', 'MAX'].includes(activeTicket.channel)
          ? `Заявка #${activeTicket.id} · сообщение и файл поставлены в доставку`
          : `Заявка #${activeTicket.id} · внешняя доставка для канала ${activeTicket.channel} пока не подключена`,
      );
      setReply('');
      setAttachment(null);
      if (fileInput.current) fileInput.current.value = '';
    } catch (error) {
      showError('Не удалось загрузить вложение', error);
    } finally {
      setSending(false);
      setSendingLabel('Сохранение…');
    }
  };

  const queueTabs: { value: typeof tab; label: string; count?: number }[] = workMode === 'chat'
    ? [
        { value: 'all', label: 'Лента' },
        { value: 'mine', label: 'Мои' },
        { value: 'unread', label: 'Непрочитанные', count: modeTickets.filter((ticket) => ticket.unread > 0).length },
      ]
    : [
        { value: 'all', label: 'Все' },
        { value: 'mine', label: 'Мои' },
        { value: 'development', label: 'В разработке', count: modeTickets.filter((ticket) => ticket.status === 'Ожидает разработки').length },
        { value: 'risk', label: 'Риск SLA', count: modeTickets.filter((ticket) => ticket.status !== 'Решена' && ticket.slaMinutes <= 30).length },
      ];
  const lastConversationMessage = [...activeTicket.messages].reverse().find((message) => ['client', 'operator', 'bot'].includes(message.kind));
  const chatNeedsReply = lastConversationMessage?.kind === 'client';
  const hasQueueFilters = Boolean(search) || tab !== 'all' || adHocCount > 0 || activeFolder !== null;
  const resetQueueFilters = () => {
    onSearch('');
    setTab('all');
    setAdHocCriteria(EMPTY_FOLDER_CRITERIA);
    setActiveFolder(null);
  };

  return (
    <div className={cx('ticket-workspace', mobileDetail && 'mobile-detail')}>
      <section className="ticket-queue" aria-label={workMode === 'chat' ? 'Лента быстрых чатов' : 'Очередь длинных заявок'}>
        <div className="work-mode-switch" aria-label="Режим работы оператора">
          <button type="button" aria-pressed={workMode === 'ticket'} className={workMode === 'ticket' ? 'is-active' : ''} onClick={() => changeWorkspaceMode('ticket')}>
            <ClipboardList size={16} /><span>Заявки</span><small>{tickets.filter((ticket) => ticket.workMode === 'ticket' && ticket.status !== 'Решена').length}</small>
          </button>
          <button type="button" aria-pressed={workMode === 'chat'} className={workMode === 'chat' ? 'is-active' : ''} onClick={() => changeWorkspaceMode('chat')}>
            <MessagesSquare size={16} /><span>Чаты</span><small>{tickets.filter((ticket) => ticket.workMode === 'chat' && ticket.status !== 'Решена').length}</small>
          </button>
        </div>
        <div className="queue-heading">
          <div>
            <h1>{workMode === 'chat' ? 'Быстрые чаты' : 'Длинные заявки'} <span>{modeTickets.filter((ticket) => ticket.status !== 'Решена').length}</span></h1>
            <p>{workMode === 'chat' ? 'Актуальная переписка · обновление 15 сек' : 'Исправления, доработки и контроль сроков'}</p>
          </div>
          <IconButton label={adHocCount > 0 ? `Фильтр очереди · активных условий: ${adHocCount}` : 'Фильтр очереди'} className={adHocCount > 0 ? 'is-active' : ''} onClick={() => setFilterOpen(true)}>
            <Filter size={18} />
            {adHocCount > 0 && <span className="filter-badge">{adHocCount}</span>}
          </IconButton>
        </div>
        <div className="queue-search">
          <Search size={16} aria-hidden="true" />
          <input value={search} onChange={(event) => onSearch(event.target.value)} placeholder={workMode === 'chat' ? 'Клиент, сообщение или номер' : 'Номер, клиент или тема'} aria-label="Поиск в очереди" />
          {search && <IconButton label="Очистить поиск" onClick={() => onSearch('')}><X size={15} /></IconButton>}
        </div>
        <div className="queue-tabs" role="tablist" aria-label="Фильтр очереди">
          {queueTabs.map(({ value, label, count }) => (
            <button key={value} type="button" role="tab" aria-selected={tab === value} className={tab === value ? 'is-active' : ''} onClick={() => setTab(value)}>
              {label}
              {count !== undefined && <span>{count}</span>}
            </button>
          ))}
        </div>
        <TicketFolders
          tickets={modeTickets}
          activeFolderId={activeFolder?.id ?? null}
          onSelectFolder={setActiveFolder}
          adHocCriteria={adHocCriteria}
          onAdHocChange={setAdHocCriteria}
          filterOpen={filterOpen}
          onFilterOpenChange={setFilterOpen}
          showToast={showToast}
          showError={showError}
        />
        <div className="queue-sort">
          <span>{filteredTickets.length} {workMode === 'chat' ? 'в ленте' : 'в очереди'}</span>
          <label>
            <span className="sr-only">Сортировка очереди</span>
            <select value={sortMode} onChange={(event) => setSortMode(event.target.value as typeof sortMode)}>
              {workMode === 'chat' ? (
                <><option value="activity">По активности</option><option value="unread">Сначала непрочитанные</option></>
              ) : (
                <><option value="priority">Сначала срочные</option><option value="new">Сначала новые</option></>
              )}
            </select>
            <ChevronDown size={14} aria-hidden="true" />
          </label>
        </div>
        <div className={cx('ticket-list', workMode === 'chat' && 'chat-ticket-list')}>
          {filteredTickets.map((ticket) => {
            const needsReply = [...ticket.messages].reverse().find((message) => ['client', 'operator', 'bot'].includes(message.kind))?.kind === 'client';
            return (
              <button key={ticket.id} type="button" className={cx('ticket-list-item', workMode === 'chat' && 'chat-list-item', activeTicket.id === ticket.id && 'is-active')} onClick={() => selectTicket(ticket.id)}>
                <span className="ticket-item-top">
                  <span className="ticket-channel"><ChannelIcon channel={ticket.channel} /><span>#{ticket.id}</span></span>
                  <span className="ticket-time">{workMode === 'chat' ? formatActivity(ticket.lastActivityAt, ticket.time) : ticket.time}</span>
                </span>
                <strong>{workMode === 'chat' ? ticket.customer : ticket.subject}</strong>
                <span className="ticket-preview">{ticket.preview}</span>
                {workMode === 'chat' ? <span className="chat-item-subject">{ticket.subject}</span> : <span className="ticket-customer">{ticket.customer}</span>}
                <span className="ticket-item-bottom">
                  <span className="ticket-item-meta">
                    {workMode === 'ticket' && ticket.status !== 'Решена' && <SlaBadge minutes={ticket.slaMinutes} />}
                    {workMode === 'ticket' && ticket.status === 'Ожидает разработки' && <span className="development-label">Разработка</span>}
                    {workMode === 'chat' && needsReply && ticket.status !== 'Решена' && <span className="chat-waiting"><i />Ждёт ответа</span>}
                    {workMode === 'chat' && ticket.status === 'Решена' && <span className="chat-resolved">Решён</span>}
                  </span>
                  {ticket.unread > 0 && <span className="unread-count">{ticket.unread}</span>}
                </span>
              </button>
            );
          })}
          {filteredTickets.length === 0 && (
            <div className="empty-state">
              <CheckCircle2 size={28} />
              <strong>{workMode === 'chat' ? 'Чаты не найдены' : 'Заявки не найдены'}</strong>
              <p>{hasQueueFilters ? 'Измените запрос или сбросьте фильтры.' : workMode === 'chat' ? 'Новые диалоги Telegram и MAX появятся здесь автоматически.' : 'Переведите обращение из чата, если потребуется исправление или доработка.'}</p>
              {hasQueueFilters && <button type="button" className="button button-secondary" onClick={resetQueueFilters}>Сбросить фильтры</button>}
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
            <button
              type="button"
              className="button button-secondary mode-transfer-button"
              disabled={modeSaving}
              aria-label={activeTicket.workMode === 'chat' ? 'Перевести в длинные заявки' : 'Перевести в быстрые чаты'}
              title={activeTicket.workMode === 'chat' ? 'Потребуется исправление или доработка' : 'Вернуть к быстрой переписке'}
              onClick={() => void changeActiveWorkMode()}
            >
              {modeSaving ? <LoaderCircle size={16} className="spin" /> : <ArrowRightLeft size={16} />}
              <span>{activeTicket.workMode === 'chat' ? 'В заявки' : 'В чаты'}</span>
            </button>
            <label className="compact-select status-select">
              <span className="sr-only">Статус заявки</span>
              <StatusBadge status={activeTicket.status} />
              <select aria-label="Статус заявки" value={activeTicket.status} onChange={(event) => {
                const status = event.target.value as TicketStatus;
                void onUpdate(activeTicket.id, { status }).then((saved) => { if (saved) showToast('Статус обновлён', status); });
              }}>
                {['Новая', 'В работе', 'Ожидает клиента', 'Ожидает разработки', 'Решена'].map((status) => <option key={status}>{status}</option>)}
              </select>
              <ChevronDown size={14} />
            </label>
            <IconButton label="Показать карточку клиента" className="context-toggle" onClick={() => setContextOpen(true)}><UserRound size={18} /></IconButton>
            <button type="button" className="button button-secondary call-button" onClick={() => setCallOpen(true)}><Phone size={17} />Позвонить</button>
          </div>
        </header>

        {activeTicket.workMode === 'chat' ? (
          <div className="sla-strip chat-flow-strip">
            <div className="sla-strip-label"><MessagesSquare size={16} /><strong>{activeTicket.status === 'Решена' ? 'Чат решён' : chatNeedsReply ? 'Клиент ждёт ответа' : 'Быстрая переписка'}</strong></div>
            {activeTicket.status !== 'Решена' && activeTicket.slaStage === 'first_response' && <SlaBadge minutes={activeTicket.slaMinutes} />}
            <span className="chat-live-update" title="Автообновление каждые 15 секунд"><i />Автообновление · 15 сек</span>
          </div>
        ) : (
          <div className="sla-strip">
            <div className="sla-strip-label"><Clock3 size={16} /><strong>{activeTicket.slaStage === 'completed' ? 'SLA выполнен' : activeTicket.slaMinutes < 0 ? `Нарушен срок ${activeTicket.slaStage === 'resolution' ? 'решения' : 'первого ответа'}` : activeTicket.slaStage === 'resolution' ? 'До решения' : 'До первого ответа'}</strong></div>
            <div className="sla-progress" aria-label={activeTicket.slaStage === 'completed' ? 'SLA выполнен' : `Осталось ${activeTicket.slaMinutes} минут`}>
              <span style={{ width: `${activeTicket.slaStage === 'completed' || activeTicket.slaMinutes < 0 ? 100 : Math.max(12, Math.min(88, 100 - activeTicket.slaMinutes / 2))}%` }} className={activeTicket.slaStage !== 'completed' && activeTicket.slaMinutes <= 30 ? 'is-warning' : ''} />
            </div>
            <span className={activeTicket.slaMinutes < 0 ? 'text-danger' : ''}>{activeTicket.slaStage === 'completed' ? 'срок соблюдён' : activeTicket.slaMinutes < 0 ? `просрочка ${Math.abs(activeTicket.slaMinutes)} мин` : `${activeTicket.slaMinutes} мин`}</span>
            <span className="sla-deadline">{activeTicket.slaStage === 'completed' ? 'Заявка решена' : activeTicket.status === 'Ожидает разработки' ? 'Ожидает исправления или доработки' : `Решение · до ${activeTicket.resolutionTime}`}</span>
          </div>
        )}

        <div className="conversation-tabs" role="tablist" aria-label="Переписка и история заявки">
          <button type="button" role="tab" aria-selected={conversationTab === 'chat'} className={conversationTab === 'chat' ? 'is-active' : ''} onClick={() => setConversationTab('chat')}>
            <MessageSquareText size={15} />Переписка
          </button>
          <button type="button" role="tab" aria-selected={conversationTab === 'activity'} className={conversationTab === 'activity' ? 'is-active' : ''} onClick={() => setConversationTab('activity')}>
            <History size={15} />История
            {activityQuery.data && activityQuery.data.length > 0 && <span className="activity-count">{activityQuery.data.length}</span>}
          </button>
        </div>

        <div className="message-scroll" aria-live="polite">
          {conversationTab === 'chat' ? (
            <>
              <div className="date-separator"><span>Сегодня, {new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(new Date())}</span></div>
              {activeTicket.messages.map((message) => <MessageBubble key={message.id} message={message} />)}
              <div ref={messagesEnd} />
            </>
          ) : (
            <TicketActivity
              events={activityQuery.data ?? []}
              isLoading={activityQuery.isLoading}
              isError={activityQuery.isError}
              errorMessage={activityQuery.error?.message}
              onRetry={() => void activityQuery.refetch()}
            />
          )}
        </div>

        {conversationTab === 'chat' && (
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
                void sendMessage();
              }
            }}
            placeholder={composerMode === 'reply' ? `Напишите ответ клиенту…` : 'Добавьте контекст для команды…'}
            aria-label={composerMode === 'reply' ? 'Текст ответа' : 'Текст внутренней заметки'}
            rows={3}
          />
          {attachment && (
            <div className="composer-attachment"><Paperclip size={14} /><span>{attachment.name} · {formatFileSize(attachment.size)}</span><IconButton label="Убрать вложение" onClick={() => setAttachment(null)}><X size={14} /></IconButton></div>
          )}
          <div className="composer-toolbar">
            <div className="composer-tools">
              <input ref={fileInput} className="sr-only" type="file" onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                if (file && (file.size <= 0 || file.size > ATTACHMENT_MAX_BYTES)) {
                  showError('Не удалось выбрать файл', new Error('Размер файла должен быть от 1 байта до 100 МБ'));
                } else setAttachment(file);
                event.target.value = '';
              }} />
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
              <button type="button" className={cx('button', composerMode === 'note' ? 'button-note' : 'button-primary')} disabled={(!reply.trim() && !attachment) || sending} onClick={() => void sendMessage()}>
                {composerMode === 'reply' ? <Send size={16} /> : <FileText size={16} />}
                {sending ? sendingLabel : composerMode === 'reply' ? 'Добавить ответ' : 'Добавить'}
              </button>
            </div>
          </div>
        </div>
        )}
      </section>

      {contextOpen && <button type="button" className="context-backdrop" aria-label="Закрыть карточку клиента" onClick={() => setContextOpen(false)} />}
      <aside className={cx('customer-context', contextOpen && 'is-open')} aria-label="Карточка клиента">
        <div className="context-heading">
          <span>Клиент и детали</span>
          <IconButton label="Закрыть карточку клиента" onClick={() => setContextOpen(false)}><X size={17} /></IconButton>
        </div>
        <div className="customer-profile">
          <Avatar initials={activeTicket.initials} size="lg" />
          <div><h3>{activeTicket.customer}</h3><p>Клиент с {activeTicket.customerSince}</p></div>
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
        <TicketProperties key={`${activeTicket.id}-${activeTicket.version}`} ticket={activeTicket} onUpdate={onUpdate} showToast={showToast} />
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

      <CallPanel key={`${activeTicket.id}-${callOpen}`} open={callOpen} onOpenChange={setCallOpen} ticket={activeTicket} />
    </div>
  );
}

function formatActivity(isoDate: string, fallbackTime: string) {
  const elapsed = Math.max(0, Date.now() - new Date(isoDate).getTime());
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return 'сейчас';
  if (minutes < 60) return `${minutes} мин`;
  if (minutes < 24 * 60) return fallbackTime;
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(new Date(isoDate));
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
        <Attachments message={message} />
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
          <Attachments message={message} />
        </div>
        {message.kind === 'bot' && <span className="bot-caption">Автоматический сценарий</span>}
      </div>
    </article>
  );
}

function Attachments({ message }: { message: Message }) {
  if (message.attachments?.length) {
    return <>{message.attachments.map((attachment) => <RealAttachment key={attachment.id} attachment={attachment} />)}</>;
  }
  return message.attachment ? <LegacyAttachment name={message.attachment} /> : null;
}

function RealAttachment({ attachment }: { attachment: TicketAttachment }) {
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const utils = trpc.useUtils();
  const open = async () => {
    setError('');
    setLoading(true);
    try {
      const result = await utils.attachments.url.fetch({ id: attachment.id });
      const anchor = document.createElement('a');
      anchor.href = result.url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.click();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось получить ссылку');
    } finally {
      setLoading(false);
    }
  };
  const pending = attachment.status !== 'ready';
  return (
    <div className="attachment-wrap">
      <button type="button" className={cx('attachment', attachment.status === 'failed' && 'is-failed')} disabled={pending || loading} onClick={() => void open()} title={attachment.error ?? undefined}>
        <span><FileText size={18} /></span>
        <span><strong>{attachment.name}</strong><small>{attachment.status === 'pending' ? 'Файл обрабатывается' : attachment.status === 'failed' ? 'Ошибка обработки файла' : `${attachment.mimeType} · ${formatFileSize(attachment.size)}`}</small></span>
        {loading ? <LoaderCircle size={16} className="spin" /> : attachment.status === 'pending' ? <Clock3 size={16} /> : attachment.status === 'failed' ? <X size={16} /> : <Download size={16} />}
      </button>
      {error && <small className="attachment-error" role="alert">{error}</small>}
    </div>
  );
}

function LegacyAttachment({ name }: { name: string }) {
  return (
    <button type="button" className="attachment" onClick={() => downloadFile(name, `Демонстрационное вложение: ${name}\nЗаявка Helpdesk-платформы.`)}>
      <span><FileText size={18} /></span>
      <span><strong>{name}</strong><small>Текстовый файл · демо</small></span>
      <Download size={16} />
    </button>
  );
}
