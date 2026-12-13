import { useState } from 'react';
import {
  Braces,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Eye,
  FileCode2,
  FileText,
  FormInput,
  Globe2,
  KeyRound,
  ListChecks,
  LoaderCircle,
  Mail,
  Phone,
  Plus,
  RadioTower,
  Save,
  Send,
  ServerCog,
  Settings2,
  ShieldCheck,
  Tags,
  Trash2,
  Webhook,
} from 'lucide-react';
import type { ApiScope, ApiToken, CreatedApiToken, EmailTemplate } from '../types';
import { Field, IconButton, Modal } from '../components/Common';
import { copyText, cx, downloadFile } from '../lib/utils';
import { trpc } from '../providers/trpc';
import { ChannelSettings } from './ChannelSettings';
import { FormsStudio } from './FormsStudio';
import { WebhookSettings } from './WebhookSettings';
import { TelephonySettingsView } from './TelephonySettings';
import { CustomFieldsSettings, LabelsSettings, OrganizationSettings } from './TicketConfigurationSettings';

interface IntegrationsProps {
  showToast: (title: string, description?: string) => void;
  showError: (title: string, error: unknown) => void;
}

export function Integrations({ showToast, showError }: IntegrationsProps) {
  const [tab, setTab] = useState<'channels' | 'organization' | 'fields' | 'labels' | 'telephony' | 'email' | 'forms' | 'api'>('channels');
  const [connectOpen, setConnectOpen] = useState(false);

  return (
    <div className="integrations-view view-container">
      <header className="view-header">
        <div>
          <div className="view-kicker"><Settings2 size={16} /> Настройки системы</div>
          <h1>Параметры</h1>
          <p>Все подключения, шаблоны, формы и внешние интеграции — в одном разделе</p>
        </div>
        {tab === 'channels' && <button type="button" className="button button-primary" onClick={() => setConnectOpen(true)}><Plus size={17} />Подключить канал</button>}
      </header>

      <div className="section-tabs" role="tablist" aria-label="Разделы параметров">
        {([
          ['channels', 'Подключения', RadioTower],
          ['organization', 'Оргструктура', Building2],
          ['fields', 'Поля заявок', ListChecks],
          ['labels', 'Метки', Tags],
          ['telephony', 'Телефония', Phone],
          ['email', 'Шаблоны писем', Mail],
          ['forms', 'Формы', FormInput],
          ['api', 'API и Webhooks', Braces],
        ] as const).map(([value, label, Icon]) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value} className={tab === value ? 'is-active' : ''} onClick={() => setTab(value)}><Icon size={16} />{label}</button>
        ))}
      </div>

      {tab === 'channels' && <ChannelSettings showToast={showToast} showError={showError} createOpen={connectOpen} onCreateOpenChange={setConnectOpen} />}
      {tab === 'organization' && <OrganizationSettings showToast={showToast} showError={showError} />}
      {tab === 'fields' && <CustomFieldsSettings showToast={showToast} showError={showError} />}
      {tab === 'labels' && <LabelsSettings showToast={showToast} showError={showError} />}
      {tab === 'telephony' && <TelephonySettingsView showToast={showToast} showError={showError} />}

      {tab === 'email' && <EmailTemplates showToast={showToast} showError={showError} />}
      {tab === 'forms' && <FormsStudio showToast={showToast} showError={showError} />}
      {tab === 'api' && <ApiSettings showToast={showToast} showError={showError} />}

    </div>
  );
}

const integrationDateFormatter = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
const formatIntegrationDate = (value: string) => integrationDateFormatter.format(new Date(value));

function previewEmail(value: string) {
  const variables: Record<string, string> = {
    'client.name': 'Анна Смирнова',
    'ticket.id': '1842',
    'ticket.group': 'Поддержка продукта',
    'agent.name': 'Алексей Морозов',
    'ticket.url': 'https://support.example.ru/tickets/1842',
    'sla.first_response': '30 минут',
    'reply.text': 'Мы проверили обращение и уже работаем над решением.',
    'csat.url': 'https://support.example.ru/csat/1842',
  };
  return value.replace(/{{\s*([\w.]+)\s*}}/g, (match, key) => variables[key] ?? match);
}

function EmailTemplates({ showToast, showError }: { showToast: (title: string, description?: string) => void; showError: (title: string, error: unknown) => void }) {
  const utils = trpc.useUtils();
  const templatesQuery = trpc.email.listTemplates.useQuery(undefined, { refetchOnWindowFocus: false });
  const smtpQuery = trpc.email.status.useQuery(undefined, { refetchOnWindowFocus: false });
  const createMutation = trpc.email.createTemplate.useMutation();
  const updateMutation = trpc.email.updateTemplate.useMutation();
  const sendMutation = trpc.email.sendTest.useMutation();
  const [selectedId, setSelectedId] = useState('');
  const [draft, setDraft] = useState<EmailTemplate | null>(null);
  const [preview, setPreview] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [testEmail, setTestEmail] = useState('operator@company.ru');
  const templates = templatesQuery.data ?? [];
  const selected = templates.find((template) => template.id === selectedId) || templates[0];
  const activeDraft = draft?.id === selected?.id ? draft : selected ?? null;

  const cacheTemplate = (template: EmailTemplate) => {
    utils.email.listTemplates.setData(undefined, (current) => {
      const exists = current?.some((item) => item.id === template.id);
      return exists
        ? current?.map((item) => item.id === template.id ? template : item)
        : [...(current ?? []), template];
    });
  };

  const update = (patch: Partial<EmailTemplate>) => {
    setDraft((current) => {
      const base = current?.id === selected?.id ? current : selected;
      return base ? { ...base, ...patch } : current;
    });
  };

  const addTemplate = async () => {
    try {
      const created = await createMutation.mutateAsync({
        name: 'Новый шаблон',
        subject: 'Тема письма',
        body: 'Здравствуйте, {{client.name}}!\n\n',
      });
      cacheTemplate(created);
      setSelectedId(created.id);
      setDraft(created);
      setPreview(false);
      showToast('Шаблон создан', 'Черновик сохранён на сервере');
    } catch (error) {
      showError('Не удалось создать шаблон', error);
    }
  };

  const saveTemplate = async () => {
    if (!activeDraft) return;
    try {
      const saved = await updateMutation.mutateAsync({
        id: activeDraft.id,
        expectedVersion: activeDraft.version,
        template: { name: activeDraft.name, subject: activeDraft.subject, body: activeDraft.body },
      });
      cacheTemplate(saved);
      setDraft(saved);
      showToast('Шаблон сохранён', `${saved.name} · версия ${saved.version}`);
    } catch (error) {
      showError('Не удалось сохранить шаблон', error);
      if (error instanceof Error && error.message.includes('другой сессии')) {
        const refreshed = await templatesQuery.refetch();
        const serverTemplate = refreshed.data?.find((template) => template.id === activeDraft.id);
        if (serverTemplate) setDraft(serverTemplate);
      }
    }
  };

  const sendTest = async () => {
    if (!activeDraft) return;
    try {
      const result = await sendMutation.mutateAsync({ templateId: activeDraft.id, recipient: testEmail.trim() });
      setTestOpen(false);
      showToast('SMTP принял письмо', result.messageId ? `ID сообщения: ${result.messageId}` : result.response);
    } catch (error) {
      showError('Тестовое письмо не отправлено', error);
    }
  };

  if (templatesQuery.isLoading) {
    return <div className="workspace-feedback" role="status"><LoaderCircle className="spin" size={25} /><strong>Загружаем шаблоны</strong><p>Читаем сохранённые версии с сервера.</p></div>;
  }
  if (templatesQuery.isError) {
    return <div className="workspace-feedback is-error" role="alert"><Mail size={27} /><strong>Не удалось загрузить шаблоны</strong><p>{templatesQuery.error.message}</p><button type="button" className="button button-secondary" onClick={() => void templatesQuery.refetch()}>Повторить</button></div>;
  }

  const dirty = Boolean(activeDraft && selected && (activeDraft.name !== selected.name || activeDraft.subject !== selected.subject || activeDraft.body !== selected.body));
  const smtpConfigured = smtpQuery.data?.configured ?? false;

  return (
    <div className="template-studio">
      <aside className="template-list">
        <div className="panel-heading"><div><h2>Шаблоны</h2><p>{templates.length} сохранено</p></div><IconButton label="Новый шаблон" disabled={createMutation.isPending} onClick={() => void addTemplate()}>{createMutation.isPending ? <LoaderCircle className="spin" size={17} /> : <Plus size={17} />}</IconButton></div>
        {templates.map((template) => <button key={template.id} type="button" className={cx('template-list-item', selected?.id === template.id && 'is-active')} onClick={() => { setSelectedId(template.id); setDraft(template); setPreview(false); }}><FileText size={17} /><span><strong>{template.name}</strong><small>{template.subject}</small></span><ChevronRight size={15} /></button>)}
        <div className="palette-note"><Mail size={16} /><span>{smtpQuery.isLoading ? 'Проверяем настройки SMTP…' : smtpConfigured ? `SMTP настроен · ${smtpQuery.data?.from}` : 'SMTP не настроен. Тестовая отправка станет доступна после добавления серверных параметров.'}</span></div>
        <div className="palette-note"><FileText size={16} /><span>HTML и текстовая версия формируются из одного шаблона. Каждое сохранение создаёт новую версию.</span></div>
      </aside>
      {activeDraft ? <section className="template-editor">
        <div className="editor-heading">
          <div><input className="template-name-input" value={activeDraft.name} onChange={(event) => update({ name: event.target.value })} aria-label="Название шаблона" /><span>Версия {activeDraft.version} · обновлён {formatIntegrationDate(activeDraft.updatedAt)}</span></div>
          <div><button type="button" className="button button-secondary" onClick={() => setPreview((value) => !value)}><Eye size={16} />{preview ? 'Редактор' : 'Предпросмотр'}</button><button type="button" className="button button-secondary" onClick={() => setTestOpen(true)}><Send size={16} />Тест</button><button type="button" className="button button-primary" disabled={!dirty || updateMutation.isPending} onClick={() => void saveTemplate()}>{updateMutation.isPending ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />}Сохранить</button></div>
        </div>
        <Field label="Тема письма"><input value={activeDraft.subject} onChange={(event) => update({ subject: event.target.value })} /></Field>
        <div className="variable-row"><span>Переменные:</span>{['{{client.name}}', '{{ticket.id}}', '{{agent.name}}', '{{ticket.url}}'].map((variable) => <button key={variable} type="button" onClick={() => update({ body: `${activeDraft.body}${activeDraft.body.endsWith(' ') ? '' : ' '}${variable}` })}>{variable}</button>)}</div>
        {preview ? (
          <div className="email-preview">
            <div className="email-preview-brand"><span className="brand-mark small"><i /><i /><i /></span><strong>Helpdesk</strong></div>
            <h3>{previewEmail(activeDraft.subject)}</h3>
            <p>{previewEmail(activeDraft.body)}</p>
            <div className="email-preview-footer">Вы получили это письмо, потому что создали обращение в службу поддержки.</div>
          </div>
        ) : <textarea className="template-body-editor" value={activeDraft.body} onChange={(event) => update({ body: event.target.value })} aria-label="Текст шаблона" />}
      </section> : <section className="template-editor"><div className="empty-state"><Mail size={26} /><strong>Шаблонов пока нет</strong><p>Создайте первый шаблон — он сразу сохранится на сервере.</p><button type="button" className="button button-primary" onClick={() => void addTemplate()}><Plus size={16} />Создать шаблон</button></div></section>}
      {activeDraft && <Modal open={testOpen} onOpenChange={setTestOpen} title="Тестовая отправка" description="На сервере будет использован сохранённый шаблон с демонстрационными значениями переменных.">
        {!smtpConfigured && <div className="inline-warning"><Mail size={17} /><span>SMTP не настроен. Укажите SMTP_URL и SMTP_FROM в серверном окружении — секреты в браузер не передаются.</span></div>}
        <Field label="Email получателя"><input type="email" value={testEmail} onChange={(event) => setTestEmail(event.target.value)} /></Field>
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => setTestOpen(false)}>Отмена</button><button type="button" className="button button-primary" disabled={!smtpConfigured || !testEmail.includes('@') || sendMutation.isPending} onClick={() => void sendTest()}>{sendMutation.isPending ? <LoaderCircle className="spin" size={16} /> : <Send size={16} />}{sendMutation.isPending ? 'Отправляем…' : 'Отправить через SMTP'}</button></div>
      </Modal>}
    </div>
  );
}

function ApiSettings({ showToast, showError }: { showToast: (title: string, description?: string) => void; showError: (title: string, error: unknown) => void }) {
  const utils = trpc.useUtils();
  const tokensQuery = trpc.apiTokens.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const createMutation = trpc.apiTokens.create.useMutation();
  const revokeMutation = trpc.apiTokens.revoke.useMutation();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [scope, setScope] = useState<'read' | 'readwrite'>('read');
  const [expiresInDays, setExpiresInDays] = useState<'30' | '90' | '365'>('90');
  const [createdSecret, setCreatedSecret] = useState<CreatedApiToken | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ApiToken | null>(null);
  const [downloading, setDownloading] = useState(false);
  const endpoint = `${window.location.origin}/api/v1`;
  const keys = tokensQuery.data ?? [];

  const downloadOpenApi = async () => {
    setDownloading(true);
    try {
      const response = await fetch(`${endpoint}/openapi.json`);
      if (!response.ok) throw new Error(`OpenAPI вернул HTTP ${response.status}`);
      downloadFile('helpdesk-openapi.json', JSON.stringify(await response.json(), null, 2), 'application/json');
    } catch (error) {
      showError('Не удалось скачать OpenAPI', error);
    } finally {
      setDownloading(false);
    }
  };

  const createToken = async () => {
    const scopes: ApiScope[] = scope === 'readwrite' ? ['tickets:read', 'tickets:write'] : ['tickets:read'];
    try {
      const created = await createMutation.mutateAsync({ name: name.trim(), scopes, expiresInDays: Number(expiresInDays) as 30 | 90 | 365 });
      utils.apiTokens.list.setData(undefined, (current) => [created.item, ...(current ?? [])]);
      setCreatedSecret(created);
      setCreateOpen(false);
      setName('');
    } catch (error) {
      showError('Не удалось создать токен', error);
    }
  };

  const closeSecret = () => {
    setCreatedSecret(null);
    createMutation.reset();
  };

  const revokeToken = async () => {
    if (!revokeTarget) return;
    try {
      await revokeMutation.mutateAsync({ id: revokeTarget.id });
      utils.apiTokens.list.setData(undefined, (current) => current?.filter((item) => item.id !== revokeTarget.id));
      showToast('Токен отозван', `${revokeTarget.name} · дальнейшие запросы будут отклонены`);
      setRevokeTarget(null);
    } catch (error) {
      showError('Не удалось отозвать токен', error);
    }
  };

  return (
    <div className="api-settings">
      <section className="api-overview">
        <div><span className="api-hero-icon"><ServerCog size={24} /></span><div><h2>Helpdesk REST API <span>v1</span></h2><p>Версионированный доступ к заявкам и сообщениям с проверкой прав и версий.</p></div></div>
        <button type="button" className="button button-secondary" disabled={downloading} onClick={() => void downloadOpenApi()}>{downloading ? <LoaderCircle className="spin" size={16} /> : <FileCode2 size={16} />}Скачать OpenAPI</button>
      </section>
      <div className="api-grid">
        <section className="api-panel">
          <div className="subsection-heading"><div><h3>Базовый адрес</h3><p>JSON · UTF-8 · Bearer token</p></div><Globe2 size={19} /></div>
          <button type="button" className="code-copy" onClick={() => { void copyText(endpoint); showToast('Адрес API скопирован'); }}><code>{endpoint}</code><Copy size={16} /></button>
          <div className="api-endpoint-list">
            {[['GET', '/tickets?status=open&assignee=me'], ['POST', '/tickets'], ['PATCH', '/tickets/{id}'], ['GET', '/tickets/{id}/messages']].map(([method, path]) => <div key={`${method}-${path}`}><span className={`http-method method-${method.toLowerCase()}`}>{method}</span><code>{path}</code></div>)}
          </div>
          <div className="api-features"><span><CheckCircle2 size={15} />Идемпотентность</span><span><CheckCircle2 size={15} />120 запросов/мин</span><span><CheckCircle2 size={15} />Correlation ID</span></div>
        </section>
        <section className="api-panel">
          <div className="subsection-heading"><div><h3>Webhooks</h3><p>Подпись, очередь и повторная доставка</p></div><Webhook size={19} /></div>
          <div className="tag-list"><span>ticket.created</span><span>ticket.updated</span><span>message.created</span></div>
          <div className="api-features"><span><ShieldCheck size={15} />HMAC-SHA256</span><span><CheckCircle2 size={15} />Transactional outbox</span><span><CheckCircle2 size={15} />Dead letter</span></div>
        </section>
      </div>
      <WebhookSettings showToast={showToast} showError={showError} />
      <section className="api-panel token-panel">
        <div className="subsection-heading"><div><h3>Токены доступа</h3><p>SHA-256 в базе, ограниченные права, срок действия и отзыв</p></div><button type="button" className="button button-primary" onClick={() => setCreateOpen(true)}><KeyRound size={16} />Создать токен</button></div>
        <div className="token-table">
          <div className="token-table-head"><span>Название</span><span>Токен</span><span>Права</span><span>Создан</span><span /></div>
          {tokensQuery.isLoading && <div className="empty-state"><LoaderCircle className="spin" size={24} /><strong>Загружаем токены</strong></div>}
          {tokensQuery.isError && <div className="empty-state"><KeyRound size={25} /><strong>Не удалось загрузить токены</strong><p>{tokensQuery.error.message}</p><button type="button" className="button button-secondary" onClick={() => void tokensQuery.refetch()}>Повторить</button></div>}
          {keys.map((key) => <div className="token-row" key={key.id}><strong>{key.name}</strong><code>{key.prefix}</code><span>{key.scopes.join(', ')}</span><span className="token-date" title={key.lastUsed ? `Последнее использование: ${formatIntegrationDate(key.lastUsed)}` : 'Токен ещё не использовался'}>{formatIntegrationDate(key.created)}<small>до {formatIntegrationDate(key.expires)}</small></span><IconButton label={`Отозвать токен ${key.name}`} onClick={() => setRevokeTarget(key)}><Trash2 size={16} /></IconButton></div>)}
          {tokensQuery.isSuccess && keys.length === 0 && <div className="empty-state"><KeyRound size={25} /><strong>Токенов нет</strong><p>Создайте токен для первой интеграции. Полное значение появится только один раз.</p></div>}
        </div>
      </section>
      <Modal open={createOpen} onOpenChange={setCreateOpen} title="Новый токен доступа" description="Сервер сохранит только SHA-256-хеш. Полное значение будет показано один раз сразу после создания.">
        <div className="form-stack"><Field label="Название"><input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="Например, CRM · синхронизация" /></Field><Field label="Права"><select value={scope} onChange={(event) => setScope(event.target.value as 'read' | 'readwrite')}><option value="read">tickets:read</option><option value="readwrite">tickets:read, tickets:write</option></select></Field><Field label="Срок действия"><select value={expiresInDays} onChange={(event) => setExpiresInDays(event.target.value as '30' | '90' | '365')}><option value="30">30 дней</option><option value="90">90 дней</option><option value="365">1 год</option></select></Field></div>
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => setCreateOpen(false)}>Отмена</button><button type="button" className="button button-primary" disabled={name.trim().length < 2 || createMutation.isPending} onClick={() => void createToken()}>{createMutation.isPending ? <LoaderCircle className="spin" size={16} /> : <KeyRound size={16} />}Создать</button></div>
      </Modal>
      <Modal open={Boolean(createdSecret)} onOpenChange={(open) => { if (!open) closeSecret(); }} title="Сохраните токен сейчас" description="После закрытия окна полное значение будет удалено из состояния страницы. Восстановить его нельзя — только создать новый токен.">
        {createdSecret && <><button type="button" className="code-copy secret-token" onClick={() => { void copyText(createdSecret.token); showToast('Токен скопирован'); }}><code>{createdSecret.token}</code><Copy size={17} /></button><div className="dialog-actions"><button type="button" className="button button-primary" onClick={closeSecret}><Check size={16} />Токен сохранён</button></div></>}
      </Modal>
      <Modal open={Boolean(revokeTarget)} onOpenChange={(open) => { if (!open) setRevokeTarget(null); }} title="Отозвать токен?" description={revokeTarget ? `${revokeTarget.name} немедленно потеряет доступ к REST API. Это действие нельзя отменить.` : ''}>
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => setRevokeTarget(null)}>Отмена</button><button type="button" className="button button-danger" disabled={revokeMutation.isPending} onClick={() => void revokeToken()}>{revokeMutation.isPending ? <LoaderCircle className="spin" size={16} /> : <Trash2 size={16} />}Отозвать</button></div>
      </Modal>
    </div>
  );
}
