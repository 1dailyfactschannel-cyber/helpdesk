import { useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Headphones, LoaderCircle, Phone, PhoneCall, ServerCog } from 'lucide-react';
import type { OriginateCallResult, Ticket } from '../types';
import { Avatar, Modal } from './Common';
import { cx } from '../lib/utils';
import { trpc } from '../providers/trpc';

export function CallPanel({
  open,
  onOpenChange,
  ticket,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ticket: Ticket;
}) {
  const utils = trpc.useUtils();
  const overviewQuery = trpc.telephony.overview.useQuery(undefined, {
    enabled: open,
    refetchOnWindowFocus: false,
  });
  const originateMutation = trpc.telephony.originate.useMutation();
  const [result, setResult] = useState<OriginateCallResult | null>(null);
  const settings = overviewQuery.data?.settings ?? null;

  const startCall = async () => {
    try {
      const initiated = await originateMutation.mutateAsync({
        ticketId: ticket.id,
        expectedVersion: ticket.version,
      });
      setResult(initiated);
      await Promise.all([
        utils.telephony.overview.invalidate(),
        utils.tickets.list.invalidate(),
        utils.tickets.byId.invalidate(),
      ]);
    } catch {
      // The mutation error is rendered with a retry action; no demo success state.
    }
  };

  const close = () => {
    if (originateMutation.isPending) return;
    setResult(null);
    originateMutation.reset();
    onOpenChange(false);
  };
  const ready = Boolean(settings?.enabled && settings.status === 'connected');

  return (
    <Modal
      open={open}
      onOpenChange={(next) => next ? onOpenChange(true) : close()}
      title="Вызов через FreePBX"
      description="Helpdesk запускает Originate через AMI. Разговор и управление вызовом выполняются в MicroSIP."
      className="call-dialog"
    >
      <div className="call-person">
        <Avatar initials={ticket.initials} size="lg" />
        <div>
          <strong>{ticket.customer}</strong>
          <span>{ticket.phone} · заявка #{ticket.id}</span>
        </div>
      </div>

      {overviewQuery.isLoading && <div className="call-handoff-state" role="status"><LoaderCircle className="spin" size={24} /><strong>Проверяем подключение</strong><p>Читаем сохранённые настройки FreePBX.</p></div>}
      {overviewQuery.isError && <div className="call-handoff-state is-error" role="alert"><AlertTriangle size={24} /><strong>Настройки недоступны</strong><p>{overviewQuery.error.message}</p></div>}

      {!overviewQuery.isLoading && !overviewQuery.isError && !result && <>
        <div className={cx('call-handoff-state', !ready && 'is-setup')}>
          {ready ? <PhoneCall size={25} /> : <ServerCog size={25} />}
          <strong>{ready ? `Оператор · добавочный ${settings?.sipExtension}` : 'FreePBX ещё не подключён'}</strong>
          <p>{ready ? 'После запуска FreePBX сначала позвонит вам в MicroSIP. Ответьте — затем начнётся набор номера клиента.' : 'Откройте «Параметры → Телефония», сохраните SIP и AMI, затем успешно проверьте подключение.'}</p>
        </div>
        {ready && <ol className="call-handoff-steps">
          <li><span>1</span>FreePBX вызывает ваш MicroSIP</li>
          <li><span>2</span>Вы отвечаете на добавочном {settings?.sipExtension}</li>
          <li><span>3</span>FreePBX соединяет вас с {ticket.phone}</li>
        </ol>}
        {originateMutation.isError && <div className="inline-warning call-error" role="alert"><AlertTriangle size={17} /><span>{originateMutation.error.message}</span></div>}
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" disabled={originateMutation.isPending} onClick={close}>Отмена</button>
          <button type="button" className="button button-primary" disabled={!ready || originateMutation.isPending} onClick={() => void startCall()}>
            {originateMutation.isPending ? <LoaderCircle className="spin" size={17} /> : <Phone size={17} />}
            {originateMutation.isPending ? 'Запускаем Originate…' : originateMutation.isError ? 'Повторить вызов' : 'Вызвать через FreePBX'}
          </button>
        </div>
      </>}

      {result && <div className="call-handoff-result" role="status">
        <span className="call-success-icon"><CheckCircle2 size={28} /></span>
        <div>
          <strong>FreePBX принял вызов</strong>
          <p>{result.call.providerResponse ?? 'Originate успешно поставлен в очередь Asterisk'}</p>
          <div className="call-next-step"><Headphones size={21} /><div><strong>Ответьте в MicroSIP</strong><span>Входящий поступит на добавочный {result.call.operatorExtension}. После ответа FreePBX позвонит клиенту {result.call.destination}.</span></div></div>
          <div className="call-action-id"><span>AMI ActionID</span><code>{result.call.actionId}</code></div>
          {!result.timelineRecorded && <div className="inline-warning"><AlertTriangle size={17} /><span>Вызов запущен, но событие не добавлено в переписку из-за параллельного изменения заявки. Обновите очередь; запись сохранена в журнале телефонии.</span></div>}
          <button type="button" className="button button-primary full-width" onClick={close}>Понятно, жду звонок <ArrowRight size={17} /></button>
        </div>
      </div>}
    </Modal>
  );
}
