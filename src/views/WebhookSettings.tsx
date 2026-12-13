import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  KeyRound,
  LoaderCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Webhook,
} from 'lucide-react';
import { WEBHOOK_EVENTS } from '@contracts/integrations';
import type {
  CreatedWebhookSubscription,
  WebhookDeliveryStatus,
  WebhookEventType,
  WebhookSubscription,
} from '../types';
import { Field, IconButton, Modal } from '../components/Common';
import { copyText, cx } from '../lib/utils';
import { trpc } from '../providers/trpc';

interface WebhookSettingsProps {
  showToast: (title: string, description?: string) => void;
  showError: (title: string, error: unknown) => void;
}

interface SecretReveal {
  name: string;
  secret: string;
  rotated: boolean;
}

const deliveryInput = { limit: 50 } as const;
const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const deliveryStatusLabels: Record<WebhookDeliveryStatus, string> = {
  pending: 'В очереди',
  sending: 'Отправка',
  retrying: 'Повтор',
  delivered: 'Доставлено',
  dead_letter: 'Dead letter',
};

function formatDate(value: string | null) {
  return value ? dateFormatter.format(new Date(value)) : '—';
}

function DeliveryStatusBadge({ status }: { status: WebhookDeliveryStatus }) {
  return <span className={cx('webhook-delivery-status', `is-${status}`)}><i />{deliveryStatusLabels[status]}</span>;
}

export function WebhookSettings({ showToast, showError }: WebhookSettingsProps) {
  const utils = trpc.useUtils();
  const statusQuery = trpc.webhooks.status.useQuery(undefined, { refetchOnWindowFocus: false });
  const subscriptionsQuery = trpc.webhooks.listSubscriptions.useQuery(undefined, { refetchOnWindowFocus: false });
  const deliveriesQuery = trpc.webhooks.listDeliveries.useQuery(deliveryInput, {
    refetchOnWindowFocus: false,
    refetchInterval: 5_000,
  });
  const createMutation = trpc.webhooks.createSubscription.useMutation();
  const enabledMutation = trpc.webhooks.setSubscriptionEnabled.useMutation();
  const rotateMutation = trpc.webhooks.rotateSubscriptionSecret.useMutation();
  const retryMutation = trpc.webhooks.retryDelivery.useMutation();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<WebhookEventType[]>([...WEBHOOK_EVENTS]);
  const [secretReveal, setSecretReveal] = useState<SecretReveal | null>(null);
  const [rotateTarget, setRotateTarget] = useState<WebhookSubscription | null>(null);
  const [deliveryId, setDeliveryId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | WebhookDeliveryStatus>('all');
  const detailsQuery = trpc.webhooks.deliveryDetails.useQuery({ id: deliveryId ?? 1 }, {
    enabled: deliveryId !== null,
    refetchOnWindowFocus: false,
  });

  const subscriptions = subscriptionsQuery.data ?? [];
  const deliveries = deliveriesQuery.data ?? [];
  const filteredDeliveries = statusFilter === 'all'
    ? deliveries
    : deliveries.filter((delivery) => delivery.status === statusFilter);
  const encryptionConfigured = statusQuery.data?.encryptionConfigured ?? false;

  const revealSecret = (result: CreatedWebhookSubscription, rotated: boolean) => {
    setSecretReveal({ name: result.item.name, secret: result.secret, rotated });
  };

  const createSubscription = async () => {
    try {
      const created = await createMutation.mutateAsync({ name: name.trim(), url: url.trim(), events });
      utils.webhooks.listSubscriptions.setData(undefined, (current) => [created.item, ...(current ?? [])]);
      setCreateOpen(false);
      setName('');
      setUrl('');
      setEvents([...WEBHOOK_EVENTS]);
      revealSecret(created, false);
    } catch (error) {
      showError('Не удалось создать подписку', error);
    }
  };

  const toggleSubscription = async (subscription: WebhookSubscription) => {
    try {
      const updated = await enabledMutation.mutateAsync({ id: subscription.id, enabled: !subscription.enabled });
      utils.webhooks.listSubscriptions.setData(undefined, (current) => current?.map((item) => item.id === updated.id ? updated : item));
      showToast(updated.enabled ? 'Подписка включена' : 'Подписка отключена', updated.name);
    } catch (error) {
      showError('Не удалось изменить подписку', error);
    }
  };

  const rotateSecret = async () => {
    if (!rotateTarget) return;
    try {
      const rotated = await rotateMutation.mutateAsync({ id: rotateTarget.id });
      utils.webhooks.listSubscriptions.setData(undefined, (current) => current?.map((item) => item.id === rotated.item.id ? rotated.item : item));
      setRotateTarget(null);
      revealSecret(rotated, true);
    } catch (error) {
      showError('Не удалось обновить секрет', error);
    }
  };

  const retryDelivery = async (id: number) => {
    try {
      const result = await retryMutation.mutateAsync({ id });
      await Promise.all([
        utils.webhooks.listDeliveries.invalidate(),
        utils.webhooks.deliveryDetails.invalidate({ id }),
        utils.webhooks.listSubscriptions.invalidate(),
      ]);
      showToast(
        result.status === 'delivered' ? 'Доставка выполнена' : 'Повторная попытка завершена',
        `Webhook #${id} · ${deliveryStatusLabels[result.status]} · попытка ${result.attemptCount}`,
      );
    } catch (error) {
      showError('Не удалось повторить доставку', error);
    }
  };

  const isSubscriptionEnabled = (id: number) => subscriptions.find((item) => item.id === id)?.enabled ?? true;

  const closeSecret = () => {
    setSecretReveal(null);
    createMutation.reset();
    rotateMutation.reset();
  };

  const refreshDeliveries = async () => {
    await Promise.all([deliveriesQuery.refetch(), subscriptionsQuery.refetch()]);
  };

  return (
    <>
      <section className="api-panel webhook-panel" id="webhooks">
        <div className="subsection-heading">
          <div><h3>Подписки Webhooks</h3><p>Подписанные события с серверной очередью и контролем секретов</p></div>
          <button type="button" className="button button-primary" disabled={!encryptionConfigured} onClick={() => setCreateOpen(true)}><Plus size={16} />Добавить подписку</button>
        </div>

        <div className="webhook-runtime-status" aria-label="Параметры доставки Webhooks">
          <div className={cx(!encryptionConfigured && 'is-warning')}>
            {encryptionConfigured ? <ShieldCheck size={16} /> : <AlertTriangle size={16} />}
            <span><strong>{encryptionConfigured ? 'Секреты зашифрованы' : 'Шифрование не настроено'}</strong><small>{encryptionConfigured ? 'AES-256-GCM · server only' : 'Требуется WEBHOOK_ENCRYPTION_KEY'}</small></span>
          </div>
          <div><RefreshCw size={16} /><span><strong>Database-backed worker</strong><small>Outbox и восстановление после перезапуска</small></span></div>
          <div><KeyRound size={16} /><span><strong>{statusQuery.data?.signature ?? 'HMAC-SHA256'}</strong><small>Подпись точного raw body</small></span></div>
          <div><Clock3 size={16} /><span><strong>До {statusQuery.data?.maxAttempts ?? 5} попыток</strong><small>Затем dead letter и ручной повтор</small></span></div>
        </div>

        {!encryptionConfigured && !statusQuery.isLoading && <div className="inline-warning webhook-config-warning"><AlertTriangle size={17} /><span>Создание и ротация недоступны: задайте серверный ключ WEBHOOK_ENCRYPTION_KEY длиной не менее 32 символов. Существующие секреты не передаются в браузер.</span></div>}
        {statusQuery.isError && <div className="inline-warning webhook-config-warning"><AlertTriangle size={17} /><span>{statusQuery.error.message}</span></div>}

        <div className="webhook-subscription-list">
          {subscriptionsQuery.isLoading && <div className="webhook-empty-compact" role="status"><LoaderCircle className="spin" size={21} /><span>Загружаем подписки…</span></div>}
          {subscriptionsQuery.isError && <div className="webhook-empty-compact is-error" role="alert"><AlertTriangle size={21} /><span>{subscriptionsQuery.error.message}</span><button type="button" className="button button-secondary" onClick={() => void subscriptionsQuery.refetch()}>Повторить</button></div>}
          {subscriptionsQuery.isSuccess && subscriptions.length === 0 && <div className="webhook-empty-compact"><Webhook size={23} /><div><strong>Подписок пока нет</strong><p>Добавьте HTTPS-приёмник и выберите события. Секрет появится только один раз.</p></div></div>}
          {subscriptions.map((subscription) => (
            <div className={cx('webhook-subscription-row', !subscription.enabled && 'is-disabled')} key={subscription.id}>
              <button type="button" role="switch" aria-checked={subscription.enabled} aria-label={`${subscription.enabled ? 'Отключить' : 'Включить'} ${subscription.name}`} className={cx('switch', subscription.enabled && 'is-on')} disabled={enabledMutation.isPending} onClick={() => void toggleSubscription(subscription)}><span /></button>
              <div className="webhook-subscription-name"><strong>{subscription.name}</strong><code title={subscription.url}>{subscription.url}</code></div>
              <div className="webhook-event-tags">{subscription.events.map((event) => <span key={event}>{event}</span>)}</div>
              <div className="webhook-subscription-secret"><code>{subscription.secretPrefix}</code><small>{subscription.lastDeliveryStatus ? <DeliveryStatusBadge status={subscription.lastDeliveryStatus} /> : 'Доставок не было'}</small></div>
              <IconButton label={`Обновить секрет ${subscription.name}`} disabled={!encryptionConfigured || rotateMutation.isPending} onClick={() => setRotateTarget(subscription)}><KeyRound size={16} /></IconButton>
            </div>
          ))}
        </div>
      </section>

      <section className="api-panel webhook-panel webhook-delivery-panel">
        <div className="subsection-heading">
          <div><h3>Журнал доставок</h3><p>Каждая попытка сохраняется отдельно · обновление каждые 5 секунд</p></div>
          <div className="webhook-log-actions">
            <select aria-label="Фильтр по статусу доставки" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as 'all' | WebhookDeliveryStatus)}>
              <option value="all">Все статусы</option>
              {Object.entries(deliveryStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <IconButton label="Обновить журнал" disabled={deliveriesQuery.isRefetching} onClick={() => void refreshDeliveries()}><RefreshCw className={deliveriesQuery.isRefetching ? 'spin' : undefined} size={16} /></IconButton>
          </div>
        </div>

        <div className="webhook-delivery-table">
          <div className="webhook-delivery-head"><span>Событие</span><span>Подписка</span><span>Заявка</span><span>Статус</span><span>Попытки</span><span>HTTP</span><span>Последняя попытка</span><span /></div>
          {deliveriesQuery.isLoading && <div className="webhook-empty-compact" role="status"><LoaderCircle className="spin" size={21} /><span>Загружаем журнал доставок…</span></div>}
          {deliveriesQuery.isError && <div className="webhook-empty-compact is-error" role="alert"><AlertTriangle size={21} /><span>{deliveriesQuery.error.message}</span><button type="button" className="button button-secondary" onClick={() => void deliveriesQuery.refetch()}>Повторить</button></div>}
          {deliveriesQuery.isSuccess && filteredDeliveries.length === 0 && <div className="webhook-empty-compact"><RefreshCw size={22} /><div><strong>{deliveries.length === 0 ? 'Доставок пока не было' : 'Нет доставок с таким статусом'}</strong><p>{deliveries.length === 0 ? 'Записи появятся после события, на которое подписан активный приёмник.' : 'Выберите другой фильтр.'}</p></div></div>}
          {filteredDeliveries.map((delivery) => (
            <div className="webhook-delivery-item" key={delivery.id}>
              <div className="webhook-delivery-row">
                <button type="button" className="webhook-event-link" onClick={() => setDeliveryId(delivery.id)}><code>{delivery.eventType}</code><ChevronRight size={14} /></button>
                <span className="webhook-delivery-subscription" title={delivery.subscriptionName}>{delivery.subscriptionName}</span>
                <button type="button" className="webhook-ticket-link" onClick={() => setDeliveryId(delivery.id)}>#{delivery.ticketId}</button>
                <span title={delivery.lastError ?? undefined}><DeliveryStatusBadge status={delivery.status} /></span>
                <span className="webhook-attempt-count">{delivery.attemptCount} / {delivery.maxAttempts}</span>
                <code className={cx('webhook-http-status', (delivery.responseStatus ?? 0) >= 400 && 'is-error')}>{delivery.responseStatus ?? '—'}</code>
                <span className="webhook-delivery-time">{formatDate(delivery.lastAttemptAt ?? delivery.createdAt)}{delivery.status === 'retrying' && <small>след. {formatDate(delivery.nextAttemptAt)}</small>}</span>
                <div className="webhook-delivery-buttons">
                  {delivery.status === 'dead_letter' && <IconButton label={isSubscriptionEnabled(delivery.subscriptionId) ? `Повторить доставку ${delivery.id}` : `Сначала включите подписку для доставки ${delivery.id}`} disabled={!isSubscriptionEnabled(delivery.subscriptionId) || retryMutation.isPending} onClick={() => void retryDelivery(delivery.id)}>{retryMutation.isPending && retryMutation.variables?.id === delivery.id ? <LoaderCircle className="spin" size={15} /> : <RotateCcw size={15} />}</IconButton>}
                  <IconButton label={`Подробнее о доставке ${delivery.id}`} onClick={() => setDeliveryId(delivery.id)}><ChevronRight size={16} /></IconButton>
                </div>
              </div>
              {delivery.lastError && <p className="webhook-delivery-error">{delivery.lastError}</p>}
            </div>
          ))}
        </div>
      </section>

      <Modal open={createOpen} onOpenChange={setCreateOpen} title="Новая Webhook-подписка" description="События будут отправляться POST-запросами с JSON. Секрет подписи сервер покажет только один раз.">
        <div className="form-stack">
          <Field label="Название"><input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="Например, CRM · синхронизация" maxLength={160} /></Field>
          <Field label="URL приёмника" hint="HTTPS обязателен. Редиректы не выполняются, тайм-аут — 8 секунд."><input type="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://client.example.ru/hooks/helpdesk" maxLength={2048} /></Field>
          <fieldset className="webhook-event-picker"><legend>События</legend><div>{WEBHOOK_EVENTS.map((event) => <label key={event}><input type="checkbox" checked={events.includes(event)} onChange={() => setEvents((current) => current.includes(event) ? current.filter((item) => item !== event) : [...current, event])} /><span><code>{event}</code></span></label>)}</div></fieldset>
        </div>
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => setCreateOpen(false)}>Отмена</button><button type="button" className="button button-primary" disabled={name.trim().length < 2 || url.trim().length < 8 || events.length === 0 || createMutation.isPending} onClick={() => void createSubscription()}>{createMutation.isPending ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}Создать подписку</button></div>
      </Modal>

      <Modal open={Boolean(rotateTarget)} onOpenChange={(open) => { if (!open) setRotateTarget(null); }} title="Обновить секрет подписи?" description={rotateTarget ? `${rotateTarget.name}: прежний секрет перестанет подписывать новые доставки. Обновите конфигурацию приёмника сразу после ротации.` : ''}>
        <div className="inline-warning"><AlertTriangle size={17} /><span>Уже созданные записи журнала сохранятся. Полный прежний секрет восстановить нельзя.</span></div>
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => setRotateTarget(null)}>Отмена</button><button type="button" className="button button-primary" disabled={rotateMutation.isPending} onClick={() => void rotateSecret()}>{rotateMutation.isPending ? <LoaderCircle className="spin" size={16} /> : <KeyRound size={16} />}Обновить секрет</button></div>
      </Modal>

      <Modal open={Boolean(secretReveal)} onOpenChange={(open) => { if (!open) closeSecret(); }} title={secretReveal?.rotated ? 'Новый секрет готов' : 'Сохраните секрет сейчас'} description={`${secretReveal?.name ?? ''}: после закрытия окна полное значение исчезнет из состояния страницы. В базе хранится только зашифрованное значение.`}>
        {secretReveal && <>
          <button type="button" className="code-copy secret-token" onClick={() => { void copyText(secretReveal.secret); showToast('Webhook-секрет скопирован'); }}><code>{secretReveal.secret}</code><Copy size={17} /></button>
          <div className="webhook-signature-note"><ShieldCheck size={16} /><span>Проверяйте заголовок <code>X-Helpdesk-Signature</code>: <code>sha256=HMAC(secret, timestamp + "." + rawBody)</code></span></div>
          <div className="dialog-actions"><button type="button" className="button button-primary" onClick={closeSecret}><Check size={16} />Секрет сохранён</button></div>
        </>}
      </Modal>

      <Modal open={deliveryId !== null} onOpenChange={(open) => { if (!open) setDeliveryId(null); }} title={detailsQuery.data ? `Доставка #${detailsQuery.data.item.id}` : 'Детали доставки'} description="Неизменяемый payload события, HTTP-результаты и отдельная запись каждой попытки." className="webhook-details-dialog">
        {detailsQuery.isLoading && <div className="webhook-empty-compact" role="status"><LoaderCircle className="spin" size={22} /><span>Загружаем детали…</span></div>}
        {detailsQuery.isError && <div className="webhook-empty-compact is-error" role="alert"><AlertTriangle size={22} /><span>{detailsQuery.error.message}</span><button type="button" className="button button-secondary" onClick={() => void detailsQuery.refetch()}>Повторить</button></div>}
        {detailsQuery.data && <div className="webhook-details-content">
          <div className="webhook-details-summary">
            <div><span>Событие</span><code>{detailsQuery.data.item.eventType}</code></div>
            <div><span>Заявка</span><strong>#{detailsQuery.data.item.ticketId}</strong></div>
            <div><span>Статус</span><DeliveryStatusBadge status={detailsQuery.data.item.status} /></div>
            <div><span>HTTP</span><strong>{detailsQuery.data.item.responseStatus ?? '—'}</strong></div>
          </div>
          <div className="webhook-details-meta"><span>Event ID: <code>{detailsQuery.data.item.eventId}</code></span><span>Создана: {formatDate(detailsQuery.data.item.createdAt)}</span><span>Следующая попытка: {formatDate(detailsQuery.data.item.nextAttemptAt)}</span></div>
          {detailsQuery.data.item.lastError && <div className="inline-warning"><AlertTriangle size={17} /><span>{detailsQuery.data.item.lastError}</span></div>}
          <section className="webhook-payload"><h4>Payload</h4><pre>{JSON.stringify(detailsQuery.data.payload, null, 2)}</pre></section>
          <section className="webhook-attempts"><h4>Попытки <span>{detailsQuery.data.attempts.length}</span></h4>{detailsQuery.data.attempts.map((attempt) => <div className="webhook-attempt-row" key={attempt.id}><span className={cx('webhook-attempt-number', attempt.status === 'failed' && 'is-failed')}>#{attempt.attemptNumber}</span><div><strong>{attempt.status === 'success' ? 'Успешно' : 'Ошибка'}{attempt.responseStatus ? ` · HTTP ${attempt.responseStatus}` : ''}</strong><small>{formatDate(attempt.attemptedAt)} · {attempt.durationMs} мс</small>{attempt.error && <p>{attempt.error}</p>}</div></div>)}</section>
          {detailsQuery.data.item.status === 'dead_letter' && <div className="dialog-actions"><button type="button" className="button button-primary" disabled={!isSubscriptionEnabled(detailsQuery.data.item.subscriptionId) || retryMutation.isPending} title={!isSubscriptionEnabled(detailsQuery.data.item.subscriptionId) ? 'Сначала включите подписку' : undefined} onClick={() => void retryDelivery(detailsQuery.data.item.id)}>{retryMutation.isPending ? <LoaderCircle className="spin" size={16} /> : <RotateCcw size={16} />}Повторить доставку</button></div>}
        </div>}
      </Modal>
    </>
  );
}
