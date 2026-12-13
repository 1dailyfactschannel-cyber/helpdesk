import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Clock3,
  Copy,
  FormInput,
  KeyRound,
  LoaderCircle,
  Mail,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
import { CHANNEL_PROVIDERS } from '@contracts/channels';
import type {
  ChannelAccount,
  ChannelDeliveryStatus,
  ChannelEventStatus,
  ChannelProvider,
  ChannelRegistrationStatus,
} from '../types';
import { ChannelIcon, Field, IconButton, Modal } from '../components/Common';
import { copyText, cx } from '../lib/utils';
import { trpc } from '../providers/trpc';

interface ChannelSettingsProps {
  showToast: (title: string, description?: string) => void;
  showError: (title: string, error: unknown) => void;
  createOpen: boolean;
  onCreateOpenChange: (open: boolean) => void;
}

type ChannelLogTab = 'accounts' | 'events' | 'deliveries';

const logInput = { limit: 50 } as const;
const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const registrationLabels: Record<ChannelRegistrationStatus, string> = {
  pending: 'Проверяется',
  connected: 'Подключено',
  requires_https: 'Нужен HTTPS',
  error: 'Ошибка',
  disabled: 'Отключён',
};

const eventStatusLabels: Record<ChannelEventStatus, string> = {
  received: 'Получено',
  processing: 'Обработка',
  processed: 'Обработано',
  ignored: 'Пропущено',
  retrying: 'Повтор',
  dead_letter: 'Dead letter',
};

const deliveryStatusLabels: Record<ChannelDeliveryStatus, string> = {
  pending: 'В очереди',
  sending: 'Отправка',
  retrying: 'Повтор',
  delivered: 'Доставлено',
  dead_letter: 'Dead letter',
};

function formatDate(value: string | null) {
  return value ? dateFormatter.format(new Date(value)) : '—';
}

function RegistrationBadge({ status }: { status: ChannelRegistrationStatus }) {
  return <span className={cx('channel-status', `is-${status}`)}><i />{registrationLabels[status]}</span>;
}

function EventStatusBadge({ status }: { status: ChannelEventStatus }) {
  return <span className={cx('channel-log-status', `is-${status}`)}><i />{eventStatusLabels[status]}</span>;
}

function DeliveryStatusBadge({ status }: { status: ChannelDeliveryStatus }) {
  return <span className={cx('channel-log-status', `is-${status}`)}><i />{deliveryStatusLabels[status]}</span>;
}

function accountError(account: ChannelAccount, fallback: string) {
  return new Error(account.lastError ?? fallback);
}

export function ChannelSettings({ showToast, showError, createOpen, onCreateOpenChange }: ChannelSettingsProps) {
  const utils = trpc.useUtils();
  const [logTab, setLogTab] = useState<ChannelLogTab>('accounts');
  const [selectedAccountId, setSelectedAccountId] = useState<number | null>(null);
  const [provider, setProvider] = useState<ChannelProvider>('Telegram');
  const [name, setName] = useState('');
  const [token, setToken] = useState('');
  const [publicBaseUrl, setPublicBaseUrl] = useState(() => window.location.origin);
  const [replacementToken, setReplacementToken] = useState('');

  const overviewQuery = trpc.channels.overview.useQuery(undefined, { refetchOnWindowFocus: false });
  const accountsQuery = trpc.channels.listAccounts.useQuery(undefined, { refetchOnWindowFocus: false });
  const eventsQuery = trpc.channels.listEvents.useQuery(logInput, {
    enabled: logTab === 'events',
    refetchOnWindowFocus: false,
    refetchInterval: logTab === 'events' ? 5_000 : false,
  });
  const deliveriesQuery = trpc.channels.listDeliveries.useQuery(logInput, {
    enabled: logTab === 'deliveries',
    refetchOnWindowFocus: false,
    refetchInterval: logTab === 'deliveries' ? 5_000 : false,
  });

  const createMutation = trpc.channels.createAccount.useMutation();
  const checkMutation = trpc.channels.checkAccount.useMutation();
  const enabledMutation = trpc.channels.setAccountEnabled.useMutation();
  const tokenMutation = trpc.channels.updateToken.useMutation();
  const retryMutation = trpc.channels.retryDelivery.useMutation();

  const overview = overviewQuery.data;
  const accounts = accountsQuery.data ?? [];
  const events = eventsQuery.data ?? [];
  const deliveries = deliveriesQuery.data ?? [];
  const selectedAccount = accounts.find((account) => account.id === selectedAccountId) ?? null;
  const encryptionConfigured = overview?.encryptionConfigured ?? false;

  const invalidateChannels = async () => {
    await Promise.all([
      utils.channels.overview.invalidate(),
      utils.channels.listAccounts.invalidate(),
      utils.channels.listEvents.invalidate(),
      utils.channels.listDeliveries.invalidate(),
    ]);
  };

  const notifyAccount = (account: ChannelAccount, successTitle: string) => {
    if (account.registrationStatus === 'error') {
      showError(successTitle, accountError(account, 'Провайдер не подтвердил подключение'));
      return;
    }
    if (account.registrationStatus === 'requires_https') {
      showToast('Профиль бота проверен', 'Webhook не зарегистрирован: опубликуйте приложение по HTTPS на порту 443 и включите канал');
      return;
    }
    showToast(successTitle, account.registrationStatus === 'connected' ? `${account.name} · webhook зарегистрирован` : account.name);
  };

  const createAccount = async () => {
    try {
      const created = await createMutation.mutateAsync({
        provider,
        name: name.trim(),
        token: token.trim(),
        publicBaseUrl: publicBaseUrl.trim(),
      });
      setToken('');
      setName('');
      onCreateOpenChange(false);
      setSelectedAccountId(created.id);
      await invalidateChannels();
      notifyAccount(created, created.registrationStatus === 'error' ? 'Канал сохранён, но не подключён' : 'Канал подключён');
    } catch (error) {
      showError('Не удалось создать подключение', error);
    }
  };

  const toggleAccount = async (account: ChannelAccount) => {
    try {
      const updated = await enabledMutation.mutateAsync({ id: account.id, enabled: !account.enabled });
      await invalidateChannels();
      if (!account.enabled) {
        notifyAccount(updated, 'Канал включён');
      } else if (updated.registrationStatus === 'error') {
        showError('Канал отключён с предупреждением', accountError(updated, 'Провайдер не подтвердил удаление webhook'));
      } else {
        showToast('Канал отключён', `${updated.name} · входящие события будут подтверждаться без создания заявок`);
      }
    } catch (error) {
      showError('Не удалось изменить состояние канала', error);
    }
  };

  const checkAccount = async (account: ChannelAccount) => {
    try {
      const updated = await checkMutation.mutateAsync({ id: account.id });
      await invalidateChannels();
      if (updated.registrationStatus === 'error') {
        showError('Проверка выявила проблему', accountError(updated, 'Webhook не зарегистрирован'));
      } else {
        showToast('Проверка завершена', updated.lastError ?? `${updated.name} · ${registrationLabels[updated.registrationStatus]}`);
      }
    } catch (error) {
      showError('Не удалось проверить подключение', error);
    }
  };

  const updateToken = async () => {
    if (!selectedAccount) return;
    try {
      const updated = await tokenMutation.mutateAsync({ id: selectedAccount.id, token: replacementToken.trim() });
      setReplacementToken('');
      await invalidateChannels();
      notifyAccount(updated, 'Токен обновлён');
    } catch (error) {
      showError('Не удалось обновить токен', error);
    }
  };

  const retryDelivery = async (id: number) => {
    try {
      const result = await retryMutation.mutateAsync({ id });
      await invalidateChannels();
      if (result.status === 'delivered') {
        showToast('Сообщение доставлено', `${result.provider} · заявка #${result.ticketId} · попытка ${result.attemptCount}`);
      } else {
        showError('Повторная отправка не завершена', new Error(result.lastError ?? deliveryStatusLabels[result.status]));
      }
    } catch (error) {
      showError('Не удалось повторить отправку', error);
    }
  };

  const refreshActiveTab = async () => {
    await Promise.all([
      overviewQuery.refetch(),
      accountsQuery.refetch(),
      logTab === 'events' ? eventsQuery.refetch() : Promise.resolve(),
      logTab === 'deliveries' ? deliveriesQuery.refetch() : Promise.resolve(),
    ]);
  };

  const refreshing = overviewQuery.isRefetching || accountsQuery.isRefetching || eventsQuery.isRefetching || deliveriesQuery.isRefetching;
  const accountBusy = checkMutation.isPending || enabledMutation.isPending || tokenMutation.isPending;

  return (
    <div className="channels-tab">
      <div className="health-strip">
        <div>
          <span className="health-icon">{overview && overview.failedDeliveries > 0 ? <AlertTriangle size={19} /> : <Activity size={19} />}</span>
          <span>
            <strong>{overview?.failedDeliveries ? 'Есть проблемы доставки' : overview?.activeAccounts ? 'Каналы обрабатывают события' : 'Контур каналов готов'}</strong>
            <small>Очередь в базе · до {overview?.maxAttempts ?? 5} попыток</small>
          </span>
        </div>
        <div><strong>{overview?.activeAccounts ?? 0} / {overview?.accounts ?? 0}</strong><span>активных подключений</span></div>
        <div><strong>{overview?.inboundToday ?? 0} / {overview?.outboundToday ?? 0}</strong><span>входящие / исходящие сегодня</span></div>
        <div><strong>{overview?.failedDeliveries ?? 0}</strong><span>ожидают повтора или dead letter</span></div>
      </div>

      {overviewQuery.isError && <div className="inline-warning channel-warning"><AlertTriangle size={17} /><span>{overviewQuery.error.message}</span><button type="button" className="button button-secondary" onClick={() => void overviewQuery.refetch()}>Повторить</button></div>}
      {!overviewQuery.isLoading && !encryptionConfigured && <div className="inline-warning channel-warning"><AlertTriangle size={17} /><span>Для подключения ботов задайте серверный CHANNEL_ENCRYPTION_KEY длиной не менее 32 символов. Токены в браузере не сохраняются.</span></div>}

      <div className="channel-workbench">
        <div className="channel-log-tabs" role="tablist" aria-label="Диагностика каналов">
          <button type="button" role="tab" aria-selected={logTab === 'accounts'} className={logTab === 'accounts' ? 'is-active' : ''} onClick={() => setLogTab('accounts')}><Settings2 size={15} />Подключения<span>{accounts.length}</span></button>
          <button type="button" role="tab" aria-selected={logTab === 'events'} className={logTab === 'events' ? 'is-active' : ''} onClick={() => setLogTab('events')}><ArrowDownLeft size={15} />Входящие</button>
          <button type="button" role="tab" aria-selected={logTab === 'deliveries'} className={logTab === 'deliveries' ? 'is-active' : ''} onClick={() => setLogTab('deliveries')}><ArrowUpRight size={15} />Исходящие{overview?.failedDeliveries ? <span className="is-alert">{overview.failedDeliveries}</span> : null}</button>
          <IconButton label="Обновить данные каналов" disabled={refreshing} onClick={() => void refreshActiveTab()}><RefreshCw className={refreshing ? 'spin' : undefined} size={16} /></IconButton>
        </div>

        {logTab === 'accounts' && <div className="integration-list channel-account-list">
          <div className="integration-list-head"><span>Канал</span><span>Состояние</span><span>Последнее событие</span><span>Включён</span><span /></div>
          {accountsQuery.isLoading && <div className="channel-empty" role="status"><LoaderCircle className="spin" size={22} /><span>Загружаем подключения…</span></div>}
          {accountsQuery.isError && <div className="channel-empty is-error" role="alert"><AlertTriangle size={22} /><span>{accountsQuery.error.message}</span><button type="button" className="button button-secondary" onClick={() => void accountsQuery.refetch()}>Повторить</button></div>}
          {accountsQuery.isSuccess && accounts.length === 0 && <div className="channel-empty"><Settings2 size={24} /><div><strong>Telegram и MAX ещё не подключены</strong><p>Добавьте токен бота. Профиль и webhook будут проверены у провайдера, без демонстрационного успеха.</p></div></div>}
          {accounts.map((account) => (
            <div className={cx('integration-row', !account.enabled && 'is-disabled')} key={account.id}>
              <div className="integration-name">
                <ChannelIcon channel={account.provider} />
                <span><strong>{account.name}</strong><small>{account.externalName ?? account.provider}{account.externalUsername ? ` · @${account.externalUsername.replace(/^@/, '')}` : ''} · {account.tokenPrefix}</small></span>
              </div>
              <div title={account.lastError ?? undefined}><RegistrationBadge status={account.registrationStatus} /></div>
              <span className="integration-metric">{formatDate(account.lastEventAt)}</span>
              <button type="button" role="switch" aria-checked={account.enabled} aria-label={`${account.enabled ? 'Отключить' : 'Включить и зарегистрировать'} ${account.name}`} className={cx('switch', account.enabled && 'is-on')} disabled={accountBusy || !encryptionConfigured} onClick={() => void toggleAccount(account)}>{enabledMutation.isPending && enabledMutation.variables?.id === account.id ? <LoaderCircle className="spin switch-loader" size={12} /> : <span />}</button>
              <button type="button" className="table-action" onClick={() => { setSelectedAccountId(account.id); setReplacementToken(''); }}><Settings2 size={16} />Настроить</button>
            </div>
          ))}
        </div>}

        {logTab === 'events' && <div className="channel-log-table">
          <div className="channel-event-head"><span>Канал</span><span>Событие</span><span>Статус</span><span>Заявка</span><span>Попытки</span><span>Получено</span></div>
          {eventsQuery.isLoading && <div className="channel-empty" role="status"><LoaderCircle className="spin" size={22} /><span>Загружаем входящие события…</span></div>}
          {eventsQuery.isError && <div className="channel-empty is-error" role="alert"><AlertTriangle size={22} /><span>{eventsQuery.error.message}</span><button type="button" className="button button-secondary" onClick={() => void eventsQuery.refetch()}>Повторить</button></div>}
          {eventsQuery.isSuccess && events.length === 0 && <div className="channel-empty"><ArrowDownLeft size={24} /><div><strong>Входящих событий пока нет</strong><p>После подписанного callback здесь появятся внешний ID, correlation ID и связанная заявка.</p></div></div>}
          {events.map((event) => <div className="channel-event-item" key={event.id}>
            <div className="channel-event-row">
              <div className="channel-log-account"><ChannelIcon channel={event.provider} /><span><strong>{event.accountName}</strong><small>{event.provider}</small></span></div>
              <div className="channel-log-event" title={`Correlation ID: ${event.id}`}><strong>{event.updateType}</strong><code>{event.externalEventId}</code></div>
              <div className="channel-log-state"><EventStatusBadge status={event.status} /></div>
              <strong className="channel-log-ticket">{event.ticketId ? `#${event.ticketId}` : '—'}</strong>
              <span className="channel-log-attempts">{event.attemptCount} / {event.maxAttempts}</span>
              <span className="channel-log-time">{formatDate(event.receivedAt)}{event.status === 'retrying' && <small>след. {formatDate(event.nextAttemptAt)}</small>}</span>
            </div>
            {event.error && <p className="channel-log-error">{event.error}</p>}
          </div>)}
        </div>}

        {logTab === 'deliveries' && <div className="channel-log-table">
          <div className="channel-delivery-head"><span>Канал</span><span>Сообщение</span><span>Статус</span><span>Попытки</span><span>HTTP</span><span>Последняя попытка</span><span /></div>
          {deliveriesQuery.isLoading && <div className="channel-empty" role="status"><LoaderCircle className="spin" size={22} /><span>Загружаем исходящие сообщения…</span></div>}
          {deliveriesQuery.isError && <div className="channel-empty is-error" role="alert"><AlertTriangle size={22} /><span>{deliveriesQuery.error.message}</span><button type="button" className="button button-secondary" onClick={() => void deliveriesQuery.refetch()}>Повторить</button></div>}
          {deliveriesQuery.isSuccess && deliveries.length === 0 && <div className="channel-empty"><ArrowUpRight size={24} /><div><strong>Исходящих сообщений пока нет</strong><p>Ответ оператора в канальной заявке атомарно попадёт в общую ленту и эту очередь доставки.</p></div></div>}
          {deliveries.map((delivery) => {
            const account = accounts.find((item) => item.id === delivery.accountId);
            return <div className="channel-delivery-item" key={delivery.id}>
              <div className="channel-delivery-row">
                <div className="channel-log-account"><ChannelIcon channel={delivery.provider} /><span><strong>{delivery.accountName}</strong><small>Заявка #{delivery.ticketId}</small></span></div>
                <div className="channel-delivery-text" title={delivery.text}><strong>{delivery.text}</strong><code>Сообщение #{delivery.messageId}</code></div>
                <div className="channel-log-state" title={delivery.lastError ?? undefined}><DeliveryStatusBadge status={delivery.status} /></div>
                <span className="channel-log-attempts">{delivery.attemptCount} / {delivery.maxAttempts}</span>
                <code className={cx('channel-http-status', (delivery.responseStatus ?? 0) >= 400 && 'is-error')}>{delivery.responseStatus ?? '—'}</code>
                <span className="channel-log-time">{formatDate(delivery.lastAttemptAt ?? delivery.createdAt)}{delivery.status === 'retrying' && <small>след. {formatDate(delivery.nextAttemptAt)}</small>}</span>
                <div className="channel-delivery-actions">{delivery.status === 'dead_letter' && <IconButton label={account?.enabled ? `Повторить отправку сообщения ${delivery.messageId}` : 'Сначала включите канал'} disabled={!account?.enabled || retryMutation.isPending} onClick={() => void retryDelivery(delivery.id)}>{retryMutation.isPending && retryMutation.variables?.id === delivery.id ? <LoaderCircle className="spin" size={15} /> : <RotateCcw size={15} />}</IconButton>}</div>
              </div>
              {delivery.lastError && <p className="channel-log-error">{delivery.lastError}</p>}
            </div>;
          })}
        </div>}
      </div>

      <div className="integration-footnote"><ShieldCheck size={17} /><span>{encryptionConfigured ? 'Токены зашифрованы AES-256-GCM, webhook-секреты хранятся как SHA-256.' : 'После настройки серверного ключа токены будут шифроваться AES-256-GCM, а webhook-секреты — храниться как SHA-256.'} Повторные callback дедуплицируются по внешнему ID.</span></div>
      <div className="channel-roadmap" aria-label="Следующие этапы интеграций">
        <span><Mail size={16} /><strong>Входящая почта</strong><small>IMAP · следующий этап</small></span>
        <span><FormInput size={16} /><strong>Публичные формы</strong><small>Обработчик отправки · следующий этап</small></span>
      </div>

      <Modal open={createOpen} onOpenChange={(open) => { if (!createMutation.isPending) onCreateOpenChange(open); }} title="Подключить Telegram или MAX" description="Сервер проверит токен и зарегистрирует webhook только после подтверждения провайдера. Полный токен не вернётся в интерфейс.">
        <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void createAccount(); }}>
          {!encryptionConfigured && <div className="inline-warning"><KeyRound size={17} /><span>Сначала настройте CHANNEL_ENCRYPTION_KEY на сервере. Без него создание защищённого подключения отключено.</span></div>}
          <Field label="Провайдер"><select value={provider} onChange={(event) => setProvider(event.target.value as ChannelProvider)}>{CHANNEL_PROVIDERS.map((item) => <option key={item} value={item}>{item}</option>)}</select></Field>
          <Field label="Название подключения" hint="Например, «Telegram · Первая линия»"><input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="Понятное название для операторов" minLength={2} maxLength={160} required /></Field>
          <Field label="Токен бота" hint={provider === 'Telegram' ? 'Формат 123456:ABC… · получается у BotFather' : 'Токен бота из кабинета MAX · передаётся только на сервер'}><input type="password" autoComplete="new-password" value={token} onChange={(event) => setToken(event.target.value)} placeholder={provider === 'Telegram' ? '123456:••••••••••••••••••••' : 'Введите токен MAX'} minLength={10} maxLength={4096} required /></Field>
          <Field label="Публичный адрес приложения" hint="Для боевого webhook требуется HTTPS на порту 443. Для локального черновика без регистрации используйте https://localhost; HTTP будет отклонён."><input type="url" value={publicBaseUrl} onChange={(event) => setPublicBaseUrl(event.target.value)} placeholder="https://support.example.ru" maxLength={2048} required /></Field>
          <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={createMutation.isPending} onClick={() => onCreateOpenChange(false)}>Отмена</button><button type="submit" className="button button-primary" disabled={!encryptionConfigured || name.trim().length < 2 || token.trim().length < 10 || publicBaseUrl.trim().length < 8 || createMutation.isPending}>{createMutation.isPending ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}{createMutation.isPending ? 'Проверяем провайдера…' : 'Проверить и подключить'}</button></div>
        </form>
      </Modal>

      <Modal open={Boolean(selectedAccount)} onOpenChange={(open) => { if (!open && !accountBusy) { setSelectedAccountId(null); setReplacementToken(''); } }} title={selectedAccount?.name ?? 'Настройки канала'} description="Реальный профиль бота, callback и диагностика регистрации у провайдера." className="integration-config-dialog">
        {selectedAccount && <div className="channel-config-content">
          <div className="config-status-line"><RegistrationBadge status={selectedAccount.registrationStatus} /><span>{selectedAccount.externalName ?? selectedAccount.provider}{selectedAccount.externalUsername ? ` · @${selectedAccount.externalUsername.replace(/^@/, '')}` : ''}</span></div>
          {selectedAccount.lastError && <div className="inline-warning"><AlertTriangle size={17} /><span>{selectedAccount.lastError}</span></div>}
          <div className="channel-config-meta">
            <div><span>Провайдер</span><strong>{selectedAccount.provider}</strong></div>
            <div><span>ID бота</span><code>{selectedAccount.externalId ?? '—'}</code></div>
            <div><span>Токен</span><code>{selectedAccount.tokenPrefix}</code></div>
            <div><span>Последняя проверка</span><strong>{formatDate(selectedAccount.lastCheckedAt)}</strong></div>
          </div>
          <Field label="Callback URL" hint="Секрет передаётся только в заголовке провайдера и не показывается в интерфейсе."><div className="channel-callback-field"><input readOnly value={selectedAccount.callbackUrl} /><IconButton label="Скопировать Callback URL" onClick={() => { void copyText(selectedAccount.callbackUrl); showToast('Callback URL скопирован'); }}><Copy size={16} /></IconButton></div></Field>
          {selectedAccount.provider === 'MAX' && <div className="channel-provider-note"><Clock3 size={16} /><span>HTTPS/443 · ответ HTTP 200 до 30 секунд · исходящая очередь ограничивает отправку в один диалог до двух сообщений в секунду.</span></div>}
          <button type="button" className="button button-secondary full-width" disabled={accountBusy} onClick={() => void checkAccount(selectedAccount)}>{checkMutation.isPending ? <LoaderCircle className="spin" size={16} /> : <Activity size={16} />}Проверить профиль и webhook</button>
          <form className="channel-token-form" onSubmit={(event) => { event.preventDefault(); void updateToken(); }}>
            <Field label="Новый токен" hint="После проверки прежний токен будет заменён. При активном канале webhook регистрируется повторно с новым секретом."><input type="password" autoComplete="new-password" value={replacementToken} onChange={(event) => setReplacementToken(event.target.value)} placeholder="Введите только для замены" minLength={10} maxLength={4096} required /></Field>
            <button type="submit" className="button button-secondary" disabled={!encryptionConfigured || replacementToken.trim().length < 10 || accountBusy}>{tokenMutation.isPending ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />}Обновить токен</button>
          </form>
          <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={accountBusy} onClick={() => setSelectedAccountId(null)}>Закрыть</button><button type="button" className={cx('button', selectedAccount.enabled ? 'button-danger-ghost' : 'button-primary')} disabled={accountBusy || !encryptionConfigured} onClick={() => void toggleAccount(selectedAccount)}>{enabledMutation.isPending ? <LoaderCircle className="spin" size={16} /> : selectedAccount.enabled ? <AlertTriangle size={16} /> : <Check size={16} />}{selectedAccount.enabled ? 'Отключить канал' : 'Включить и зарегистрировать'}</button></div>
        </div>}
      </Modal>
    </div>
  );
}
