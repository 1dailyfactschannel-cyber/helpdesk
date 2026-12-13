import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Copy,
  Headphones,
  LoaderCircle,
  Phone,
  PhoneCall,
  Save,
  ServerCog,
  ShieldCheck,
} from 'lucide-react';
import { SIP_TRANSPORTS } from '@contracts/telephony';
import type { SaveTelephonySettingsInput, SipTransport, TelephonyConnectionStatus, TelephonySettings } from '../types';
import { Field, IconButton } from '../components/Common';
import { copyText, cx } from '../lib/utils';
import { trpc } from '../providers/trpc';

interface TelephonySettingsProps {
  showToast: (title: string, description?: string) => void;
  showError: (title: string, error: unknown) => void;
}

type TelephonyDraft = Omit<SaveTelephonySettingsInput, 'expectedVersion' | 'sipSecret' | 'amiSecret'> & {
  sipSecret: string;
  amiSecret: string;
};

const emptyDraft: TelephonyDraft = {
  sipServer: '',
  sipPort: 5060,
  sipTransport: 'UDP',
  sipExtension: '101',
  sipDisplayName: 'Оператор поддержки',
  sipSecret: '',
  amiHost: '',
  amiPort: 5038,
  amiUseTls: false,
  amiUsername: 'helpdesk',
  amiSecret: '',
  dialContext: 'from-internal',
  callerId: '',
  callTimeoutSeconds: 30,
};

const statusLabels: Record<TelephonyConnectionStatus, string> = {
  pending: 'Требуется проверка',
  connected: 'Подключено',
  error: 'Ошибка подключения',
  disabled: 'Отключено',
};

const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function draftFromSettings(settings: TelephonySettings): TelephonyDraft {
  return {
    sipServer: settings.sipServer,
    sipPort: settings.sipPort,
    sipTransport: settings.sipTransport,
    sipExtension: settings.sipExtension,
    sipDisplayName: settings.sipDisplayName,
    sipSecret: '',
    amiHost: settings.amiHost,
    amiPort: settings.amiPort,
    amiUseTls: settings.amiUseTls,
    amiUsername: settings.amiUsername,
    amiSecret: '',
    dialContext: settings.dialContext,
    callerId: settings.callerId,
    callTimeoutSeconds: settings.callTimeoutSeconds,
  };
}

export function TelephonySettingsView({ showToast, showError }: TelephonySettingsProps) {
  const utils = trpc.useUtils();
  const overviewQuery = trpc.telephony.overview.useQuery(undefined, { refetchOnWindowFocus: false });
  const saveMutation = trpc.telephony.saveSettings.useMutation();
  const checkMutation = trpc.telephony.checkConnection.useMutation();
  const disableMutation = trpc.telephony.disable.useMutation();
  const [draft, setDraft] = useState<TelephonyDraft>(emptyDraft);
  const [draftVersion, setDraftVersion] = useState(0);
  const overview = overviewQuery.data;
  const settings = overview?.settings ?? null;
  const settingsVersion = settings?.version ?? 0;

  if (draftVersion !== settingsVersion) {
    setDraftVersion(settingsVersion);
    setDraft(settings ? draftFromSettings(settings) : emptyDraft);
  }

  const dirty = useMemo(() => {
    if (!settings) return true;
    const saved = draftFromSettings(settings);
    return (Object.keys(saved) as Array<keyof TelephonyDraft>).some((key) => {
      if (key === 'sipSecret' || key === 'amiSecret') return Boolean(draft[key]);
      return draft[key] !== saved[key];
    });
  }, [draft, settings]);

  const update = <K extends keyof TelephonyDraft>(key: K, value: TelephonyDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const applySettings = (updated: TelephonySettings) => {
    utils.telephony.overview.setData(undefined, (current) => current ? { ...current, settings: updated } : current);
    setDraft(draftFromSettings(updated));
  };

  const save = async () => {
    try {
      const saved = await saveMutation.mutateAsync({
        ...draft,
        expectedVersion: settings?.version,
        sipSecret: draft.sipSecret || undefined,
        amiSecret: draft.amiSecret || undefined,
        callerId: draft.callerId || undefined,
      });
      applySettings(saved);
      showToast('Настройки телефонии сохранены', 'Теперь проверьте AMI, чтобы разрешить исходящие вызовы');
    } catch (error) {
      showError('Не удалось сохранить телефонию', error);
      if (error instanceof Error && error.message.includes('другой сессии')) await overviewQuery.refetch();
    }
  };

  const check = async () => {
    try {
      const checked = await checkMutation.mutateAsync();
      applySettings(checked);
      showToast('FreePBX подключён', `AMI отвечает · вызовы через добавочный ${checked.sipExtension} разрешены`);
    } catch (error) {
      showError('FreePBX не подключён', error);
      await overviewQuery.refetch();
    }
  };

  const disable = async () => {
    try {
      const disabled = await disableMutation.mutateAsync();
      applySettings(disabled);
      showToast('Исходящие вызовы отключены', 'Настройки сохранены, повторное включение выполняется проверкой AMI');
    } catch (error) {
      showError('Не удалось отключить телефонию', error);
    }
  };

  if (overviewQuery.isLoading) {
    return <div className="workspace-feedback" role="status"><LoaderCircle className="spin" size={25} /><strong>Загружаем телефонию</strong><p>Читаем конфигурацию и журнал вызовов.</p></div>;
  }
  if (overviewQuery.isError) {
    return <div className="workspace-feedback is-error" role="alert"><AlertTriangle size={26} /><strong>Не удалось загрузить телефонию</strong><p>{overviewQuery.error.message}</p><button type="button" className="button button-secondary" onClick={() => void overviewQuery.refetch()}>Повторить</button></div>;
  }

  const busy = saveMutation.isPending || checkMutation.isPending || disableMutation.isPending;
  const requiredFilled = draft.sipServer && draft.sipExtension && draft.sipDisplayName.trim().length >= 2 && draft.amiHost && draft.amiUsername && draft.dialContext;
  const secretsFilled = settings ? true : Boolean(draft.sipSecret && draft.amiSecret);
  const canSave = Boolean(requiredFilled && secretsFilled && dirty && overview?.encryptionConfigured && !busy);
  const canCheck = Boolean(settings && !dirty && !busy);

  return (
    <div className="telephony-settings">
      <div className="health-strip telephony-health">
        <div>
          <span className="health-icon"><PhoneCall size={19} /></span>
          <span><strong>{settings ? statusLabels[settings.status] : 'FreePBX ещё не настроен'}</strong><small>{settings?.enabled ? 'Исходящие вызовы разрешены' : 'MicroSIP + Asterisk Manager Interface'}</small></span>
        </div>
        <div><strong>{settings?.sipExtension ?? '—'}</strong><span>добавочный оператора</span></div>
        <div><strong>{settings ? `${settings.amiHost}:${settings.amiPort}` : '—'}</strong><span>AMI · {settings?.amiUseTls ? 'TLS' : 'TCP'}</span></div>
        <div><strong>{overview?.recentCalls.length ?? 0}</strong><span>последних вызовов</span></div>
      </div>

      {!overview?.encryptionConfigured && <div className="inline-warning channel-warning"><AlertTriangle size={17} /><span>Для защищённого хранения паролей SIP и AMI задайте серверный CHANNEL_ENCRYPTION_KEY длиной не менее 32 символов.</span></div>}
      {settings?.lastError && <div className="inline-warning channel-warning"><AlertTriangle size={17} /><span>{settings.lastError}</span></div>}

      <div className="telephony-layout">
        <form className="telephony-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <section className="telephony-section">
            <div className="telephony-section-heading"><Headphones size={18} /><div><h2>MicroSIP оператора</h2><p>PJSIP-добавочный, на который FreePBX позвонит первым</p></div></div>
            <div className="telephony-grid">
              <Field label="SIP-сервер FreePBX" hint="Домен или IPv4 без протокола"><input value={draft.sipServer} onChange={(event) => update('sipServer', event.target.value)} placeholder="pbx.company.ru" autoComplete="off" required /></Field>
              <Field label="SIP-порт"><input type="number" min={1} max={65535} value={draft.sipPort} onChange={(event) => update('sipPort', Number(event.target.value))} required /></Field>
              <Field label="Добавочный"><input value={draft.sipExtension} onChange={(event) => update('sipExtension', event.target.value)} inputMode="numeric" pattern="[0-9]{2,20}" placeholder="101" required /></Field>
              <Field label="Транспорт"><select value={draft.sipTransport} onChange={(event) => update('sipTransport', event.target.value as SipTransport)}>{SIP_TRANSPORTS.map((transport) => <option key={transport}>{transport}</option>)}</select></Field>
              <Field label="Имя оператора"><input value={draft.sipDisplayName} onChange={(event) => update('sipDisplayName', event.target.value)} minLength={2} maxLength={160} required /></Field>
              <Field label="Пароль SIP" hint={settings?.sipSecretConfigured ? 'Сохранён. Оставьте пустым, чтобы не менять.' : 'Secret PJSIP-добавочного из FreePBX'}><input type="password" value={draft.sipSecret} onChange={(event) => update('sipSecret', event.target.value)} autoComplete="new-password" placeholder={settings?.sipSecretConfigured ? '••••••••••••' : 'Введите SIP Secret'} minLength={8} required={!settings} /></Field>
            </div>
          </section>

          <section className="telephony-section">
            <div className="telephony-section-heading"><ServerCog size={18} /><div><h2>FreePBX · AMI</h2><p>Отдельная учётная запись только для проверки и Originate</p></div></div>
            <div className="telephony-grid">
              <Field label="AMI-сервер" hint="Обычно тот же FreePBX; доступ только по VPN или из доверенной сети"><input value={draft.amiHost} onChange={(event) => update('amiHost', event.target.value)} placeholder="pbx.company.ru" autoComplete="off" required /></Field>
              <Field label="AMI-порт" hint="TCP: 5038 · TLS обычно: 5039"><input type="number" min={1} max={65535} value={draft.amiPort} onChange={(event) => update('amiPort', Number(event.target.value))} required /></Field>
              <Field label="Пользователь AMI"><input value={draft.amiUsername} onChange={(event) => update('amiUsername', event.target.value)} autoComplete="off" required /></Field>
              <Field label="Секрет AMI" hint={settings?.amiSecretConfigured ? 'Сохранён. Оставьте пустым, чтобы не менять.' : 'Пароль учётной записи Asterisk Manager'}><input type="password" value={draft.amiSecret} onChange={(event) => update('amiSecret', event.target.value)} autoComplete="new-password" placeholder={settings?.amiSecretConfigured ? '••••••••••••' : 'Введите AMI Secret'} minLength={8} required={!settings} /></Field>
            </div>
            <label className="telephony-checkbox"><input type="checkbox" checked={draft.amiUseTls} onChange={(event) => update('amiUseTls', event.target.checked)} /><span><strong>TLS для AMI</strong><small>Используется проверка сертификата; самоподписанный сертификат потребуется добавить в доверенные на сервере Helpdesk.</small></span></label>
          </section>

          <section className="telephony-section">
            <div className="telephony-section-heading"><Phone size={18} /><div><h2>Маршрут вызова</h2><p>После ответа оператора номер клиента отправляется в этот контекст FreePBX</p></div></div>
            <div className="telephony-grid telephony-grid-three">
              <Field label="Dialplan Context" hint="Для стандартной FreePBX обычно from-internal"><input value={draft.dialContext} onChange={(event) => update('dialContext', event.target.value)} required /></Field>
              <Field label="Caller ID" hint="Необязательно; только номер, разрешённый вашей АТС"><input value={draft.callerId} onChange={(event) => update('callerId', event.target.value)} placeholder="+74951234567" /></Field>
              <Field label="Ожидание ответа"><div className="telephony-number-suffix"><input type="number" min={5} max={120} value={draft.callTimeoutSeconds} onChange={(event) => update('callTimeoutSeconds', Number(event.target.value))} required /><span>сек</span></div></Field>
            </div>
          </section>

          <div className="telephony-actions">
            <button type="submit" className="button button-primary" disabled={!canSave}>{saveMutation.isPending ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />}{saveMutation.isPending ? 'Сохраняем…' : 'Сохранить настройки'}</button>
            <button type="button" className="button button-secondary" disabled={!canCheck} title={dirty ? 'Сначала сохраните изменения' : undefined} onClick={() => void check()}>{checkMutation.isPending ? <LoaderCircle className="spin" size={16} /> : <Activity size={16} />}{checkMutation.isPending ? 'Проверяем AMI…' : 'Проверить и включить'}</button>
            {settings?.enabled && <button type="button" className="button button-danger-ghost" disabled={busy} onClick={() => void disable()}>Отключить вызовы</button>}
          </div>
        </form>

        <aside className="telephony-guide" aria-label="Инструкция по подключению">
          <span className="telephony-guide-kicker">Схема подключения</span>
          <h2>Helpdesk → FreePBX → MicroSIP → клиент</h2>
          <ol>
            <li><span>1</span><div><strong>Создайте PJSIP Extension</strong><p>В FreePBX откройте Applications → Extensions. Укажите добавочный и Secret из формы.</p></div></li>
            <li><span>2</span><div><strong>Настройте MicroSIP</strong><p>Добавьте SIP Account: сервер, Username и Login — добавочный, Domain — адрес FreePBX, Password — SIP Secret.</p></div></li>
            <li><span>3</span><div><strong>Создайте AMI User</strong><p>Разрешите только необходимые права call/originate и ограничьте доступ по IP. После сохранения нажмите «Проверить и включить».</p></div></li>
          </ol>
          <div className="telephony-config-copy">
            <div><span>SIP server</span><code>{draft.sipServer || '—'}{draft.sipServer && draft.sipPort !== 5060 ? `:${draft.sipPort}` : ''}</code>{draft.sipServer && <IconButton label="Скопировать SIP-сервер" onClick={() => { void copyText(`${draft.sipServer}:${draft.sipPort}`); showToast('SIP-сервер скопирован'); }}><Copy size={14} /></IconButton>}</div>
            <div><span>Username / Login</span><code>{draft.sipExtension}</code><IconButton label="Скопировать добавочный" onClick={() => { void copyText(draft.sipExtension); showToast('Добавочный скопирован'); }}><Copy size={14} /></IconButton></div>
            <div><span>Transport</span><code>{draft.sipTransport}</code></div>
          </div>
          <div className="telephony-security"><ShieldCheck size={17} /><p>Не публикуйте AMI в открытом интернете. SIP Secret вводится в MicroSIP локально; Helpdesk не настраивает софтфон удалённо и не показывает сохранённые пароли.</p></div>
        </aside>
      </div>

      <section className="telephony-history">
        <div className="section-title-row"><div><h2>Журнал запуска вызовов</h2><p>Фиксируется ответ AMI, а не факт разговора или его длительность</p></div><PhoneCall size={18} /></div>
        {overview?.recentCalls.length ? <div className="telephony-call-list">
          <div className="telephony-call-head"><span>Дата</span><span>Заявка / клиент</span><span>Номер</span><span>Добавочный</span><span>Результат AMI</span></div>
          {overview.recentCalls.map((call) => <div className="telephony-call-row" key={call.id}>
            <time>{dateFormatter.format(new Date(call.createdAt))}</time>
            <span><strong>#{call.ticketId} · {call.customerName}</strong><code title={call.actionId}>{call.actionId.slice(0, 22)}…</code></span>
            <strong>{call.destination}</strong>
            <span>{call.operatorExtension}</span>
            <span className={cx('telephony-call-status', `is-${call.status}`)}><i />{call.status === 'initiated' ? call.providerResponse ?? 'Originate принят' : call.status === 'failed' ? call.error ?? 'Ошибка' : 'Ожидает ответа AMI'}</span>
          </div>)}
        </div> : <div className="channel-empty"><PhoneCall size={24} /><div><strong>Вызовов ещё не было</strong><p>После настройки откройте заявку, нажмите «Позвонить» и подтвердите запуск. Ответьте на входящий в MicroSIP.</p></div></div>}
      </section>
    </div>
  );
}
