import { useMemo, useState } from 'react';
import {
  Activity,
  Braces,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Code2,
  Copy,
  Eye,
  FileCode2,
  FileText,
  FormInput,
  Globe2,
  KeyRound,
  Link2,
  Mail,
  Plus,
  RadioTower,
  Save,
  Send,
  ServerCog,
  Settings2,
  ShieldCheck,
  Trash2,
  Webhook,
} from 'lucide-react';
import type { Channel } from '../types';
import { ChannelIcon, Field, IconButton, Modal, StatusBadge, copyText, cx, downloadFile } from '../components/Common';

interface Integration {
  id: string;
  channel: Channel | 'API';
  name: string;
  description: string;
  status: 'Подключено' | 'Требует настройки';
  enabled: boolean;
  metric: string;
}

const initialIntegrations: Integration[] = [
  { id: 'telegram-main', channel: 'Telegram', name: 'Telegram · Основной бот', description: '@helpdesk_support_bot · webhook', status: 'Подключено', enabled: true, metric: '182 сообщения сегодня' },
  { id: 'max-main', channel: 'MAX', name: 'MAX · Поддержка клиентов', description: 'Верифицированный профиль · webhook', status: 'Подключено', enabled: true, metric: '96 сообщений сегодня' },
  { id: 'sip-main', channel: 'Телефония', name: 'Облачная АТС · Москва', description: 'SIP/WebRTC · 24 оператора · записи 90 дней', status: 'Подключено', enabled: true, metric: '47 звонков · 3 пропущено' },
  { id: 'mail-main', channel: 'Email', name: 'support@company.ru', description: 'IMAP/SMTP · SPF, DKIM и DMARC', status: 'Подключено', enabled: true, metric: '68 писем · 0 ошибок' },
  { id: 'api-main', channel: 'API', name: 'REST API и Webhooks', description: 'API v1 · OpenAPI 3.1 · подписанные события', status: 'Подключено', enabled: true, metric: '12 480 запросов · p95 180 мс' },
];

const initialTemplates = [
  { id: 'created', name: 'Заявка создана', subject: 'Заявка №{{ticket.id}} принята', body: 'Здравствуйте, {{client.name}}!\n\nВаша заявка №{{ticket.id}} зарегистрирована. Мы уже передали её специалисту группы «{{ticket.group}}».\n\nПервый ответ — в течение {{sla.first_response}}.\n\nСледить за статусом можно по ссылке: {{ticket.url}}' },
  { id: 'reply', name: 'Новый ответ оператора', subject: 'Новый ответ по заявке №{{ticket.id}}', body: 'Здравствуйте, {{client.name}}!\n\nОператор {{agent.name}} ответил на вашу заявку №{{ticket.id}}.\n\n{{reply.text}}\n\nОткрыть переписку: {{ticket.url}}' },
  { id: 'resolved', name: 'Заявка решена', subject: 'Заявка №{{ticket.id}} решена', body: 'Здравствуйте, {{client.name}}!\n\nМы отметили вашу заявку №{{ticket.id}} как решённую. Если вопрос остался, просто ответьте на это письмо.\n\nОцените качество обслуживания: {{csat.url}}' },
];

interface IntegrationsProps {
  showToast: (title: string, description?: string) => void;
}

export function Integrations({ showToast }: IntegrationsProps) {
  const [tab, setTab] = useState<'channels' | 'email' | 'forms' | 'api'>('channels');
  const [integrations, setIntegrations] = useState(initialIntegrations);
  const [connectOpen, setConnectOpen] = useState(false);
  const [selectedIntegration, setSelectedIntegration] = useState<Integration | null>(null);
  const [newType, setNewType] = useState<Channel>('Telegram');
  const [newName, setNewName] = useState('');

  const toggleIntegration = (id: string) => {
    setIntegrations((current) => current.map((item) => item.id === id ? { ...item, enabled: !item.enabled } : item));
    const integration = integrations.find((item) => item.id === id);
    if (integration) showToast(integration.enabled ? 'Канал приостановлен' : 'Канал включён', `${integration.name} · демонстрационный режим`);
  };

  const addIntegration = () => {
    if (!newName.trim()) return;
    const integration: Integration = {
      id: `${newType}-${Date.now()}`,
      channel: newType,
      name: newName.trim(),
      description: 'Новое подключение · требуется проверка параметров',
      status: 'Требует настройки',
      enabled: false,
      metric: 'Событий пока нет',
    };
    setIntegrations((current) => [...current, integration]);
    setConnectOpen(false);
    setNewName('');
    setSelectedIntegration(integration);
    showToast('Подключение добавлено', 'Заполните параметры и включите канал');
  };

  return (
    <div className="integrations-view view-container">
      <header className="view-header">
        <div>
          <div className="view-kicker"><RadioTower size={16} /> Коммуникации</div>
          <h1>Каналы и интеграции</h1>
          <p>Подключения, шаблоны, формы и внешний API — в одном разделе</p>
        </div>
        {tab === 'channels' && <button type="button" className="button button-primary" onClick={() => setConnectOpen(true)}><Plus size={17} />Подключить канал</button>}
      </header>

      <div className="section-tabs" role="tablist" aria-label="Настройки коммуникаций">
        {([
          ['channels', 'Каналы', RadioTower],
          ['email', 'Шаблоны писем', Mail],
          ['forms', 'Формы', FormInput],
          ['api', 'API и Webhooks', Braces],
        ] as const).map(([value, label, Icon]) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value} className={tab === value ? 'is-active' : ''} onClick={() => setTab(value)}><Icon size={16} />{label}</button>
        ))}
      </div>

      {tab === 'channels' && (
        <div className="channels-tab">
          <div className="health-strip">
            <div><span className="health-icon"><Activity size={19} /></span><span><strong>Все системы работают</strong><small>Последняя проверка · только что</small></span></div>
            <div><strong>{integrations.filter((item) => item.enabled).length}</strong><span>активных подключений</span></div>
            <div><strong>99,98%</strong><span>успешная доставка</span></div>
            <div><strong>2 /с</strong><span>лимит MAX на диалог</span></div>
          </div>
          <div className="integration-list">
            <div className="integration-list-head"><span>Канал</span><span>Состояние</span><span>Активность</span><span>Включён</span><span /></div>
            {integrations.map((integration) => (
              <div className={cx('integration-row', !integration.enabled && 'is-disabled')} key={integration.id}>
                <div className="integration-name">
                  {integration.channel === 'API' ? <span className="channel-icon channel-api"><Code2 size={16} /></span> : <ChannelIcon channel={integration.channel} />}
                  <span><strong>{integration.name}</strong><small>{integration.description}</small></span>
                </div>
                <div><StatusBadge status={integration.enabled ? integration.status : 'Приостановлен'} /></div>
                <span className="integration-metric">{integration.metric}</span>
                <button type="button" role="switch" aria-checked={integration.enabled} aria-label={`${integration.enabled ? 'Отключить' : 'Включить'} ${integration.name}`} className={cx('switch', integration.enabled && 'is-on')} onClick={() => toggleIntegration(integration.id)}><span /></button>
                <button type="button" className="table-action" onClick={() => setSelectedIntegration(integration)}><Settings2 size={16} />Настроить</button>
              </div>
            ))}
          </div>
          <div className="integration-footnote"><ShieldCheck size={17} /><span>Токены и секреты хранятся в защищённом хранилище. В журналах отображаются только маскированные значения.</span></div>
        </div>
      )}

      {tab === 'email' && <EmailTemplates showToast={showToast} />}
      {tab === 'forms' && <FormsStudio showToast={showToast} />}
      {tab === 'api' && <ApiSettings showToast={showToast} />}

      <Modal open={connectOpen} onOpenChange={setConnectOpen} title="Подключить канал" description="В прототипе создаётся демонстрационное подключение. Для боевой работы потребуются реальные ключи и проверка провайдера.">
        <div className="form-stack">
          <Field label="Тип канала">
            <select value={newType} onChange={(event) => setNewType(event.target.value as Channel)}>
              {['Telegram', 'MAX', 'Телефония', 'Email', 'Форма'].map((channel) => <option key={channel}>{channel}</option>)}
            </select>
          </Field>
          <Field label="Название подключения" hint="Например, «MAX · Поддержка партнёров»">
            <input autoFocus value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Введите понятное название" />
          </Field>
        </div>
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => setConnectOpen(false)}>Отмена</button><button type="button" className="button button-primary" disabled={!newName.trim()} onClick={addIntegration}><Plus size={16} />Добавить</button></div>
      </Modal>

      <IntegrationConfig integration={selectedIntegration} onClose={() => setSelectedIntegration(null)} showToast={showToast} />
    </div>
  );
}

function IntegrationConfig({ integration, onClose, showToast }: { integration: Integration | null; onClose: () => void; showToast: (title: string, description?: string) => void }) {
  if (!integration) return null;
  return (
    <Modal open={Boolean(integration)} onOpenChange={(open) => { if (!open) onClose(); }} title={integration.name} description="Параметры подключения, ограничения и диагностика канала." className="integration-config-dialog">
      <div className="config-status-line"><StatusBadge status={integration.status} /><span>{integration.metric}</span></div>
      <div className="form-stack" key={integration.id}>
        <Field label="Отображаемое название"><input defaultValue={integration.name} /></Field>
        {integration.channel === 'Telegram' && <Field label="Токен бота" hint="Секрет будет скрыт после сохранения"><input type="password" defaultValue="8234000000:AAH-demo-token" /></Field>}
        {integration.channel === 'MAX' && <>
          <Field label="Webhook URL" hint="HTTPS, порт 443 · ответ HTTP 200 до начала бизнес-обработки"><input defaultValue="https://support.company.ru/hooks/max/main" /></Field>
          <div className="config-inline-fields"><Field label="Лимит на диалог"><select defaultValue="2"><option value="2">2 сообщения/с</option><option value="1">1 сообщение/с</option></select></Field><Field label="Тайм-аут ответа"><select defaultValue="5"><option value="5">5 секунд</option><option value="10">10 секунд</option></select></Field></div>
        </>}
        {integration.channel === 'Телефония' && <><Field label="SIP-сервер"><input defaultValue="sip.cloud-pbx.example.ru" /></Field><Field label="Очередь по умолчанию"><select defaultValue="support"><option value="support">Первая линия</option><option value="sales">Продажи</option></select></Field></>}
        {integration.channel === 'Email' && <><Field label="Адрес ящика"><input type="email" defaultValue="support@company.ru" /></Field><div className="dns-status"><CheckCircle2 size={16} /><span>SPF</span><strong>Настроен</strong><CheckCircle2 size={16} /><span>DKIM</span><strong>Настроен</strong><CheckCircle2 size={16} /><span>DMARC</span><strong>Настроен</strong></div></>}
        {integration.channel === 'API' && <><Field label="Webhook для событий"><input defaultValue="https://client.example.ru/hooks/helpdesk" /></Field><Field label="Подпись событий"><select defaultValue="sha256"><option value="sha256">HMAC-SHA256</option></select></Field></>}
        {integration.channel === 'Форма' && <Field label="Адрес публичной формы"><input defaultValue="https://support.company.ru/forms/main" /></Field>}
      </div>
      <button type="button" className="button button-secondary full-width" onClick={() => showToast('Проверка завершена', 'Демо: параметры подключения выглядят корректно')}><Activity size={16} />Проверить подключение</button>
      <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={onClose}>Отмена</button><button type="button" className="button button-primary" onClick={() => { onClose(); showToast('Настройки сохранены', integration.name); }}><Save size={16} />Сохранить</button></div>
    </Modal>
  );
}

function EmailTemplates({ showToast }: { showToast: (title: string, description?: string) => void }) {
  const [templates, setTemplates] = useState(initialTemplates);
  const [selectedId, setSelectedId] = useState('created');
  const [preview, setPreview] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [testEmail, setTestEmail] = useState('operator@company.ru');
  const selected = templates.find((template) => template.id === selectedId) || templates[0];
  const update = (patch: Partial<(typeof templates)[number]>) => setTemplates((current) => current.map((template) => template.id === selected.id ? { ...template, ...patch } : template));

  const addTemplate = () => {
    const id = `template-${Date.now()}`;
    setTemplates((current) => [...current, { id, name: 'Новый шаблон', subject: 'Тема письма', body: 'Здравствуйте, {{client.name}}!\n\n' }]);
    setSelectedId(id);
    setPreview(false);
  };

  return (
    <div className="template-studio">
      <aside className="template-list">
        <div className="panel-heading"><div><h2>Шаблоны</h2><p>{templates.length} активных</p></div><IconButton label="Новый шаблон" onClick={addTemplate}><Plus size={17} /></IconButton></div>
        {templates.map((template) => <button key={template.id} type="button" className={cx('template-list-item', selected.id === template.id && 'is-active')} onClick={() => setSelectedId(template.id)}><FileText size={17} /><span><strong>{template.name}</strong><small>{template.subject}</small></span><ChevronRight size={15} /></button>)}
        <div className="palette-note"><Mail size={16} /><span>У каждого письма есть HTML и текстовая версия, предпросмотр и история изменений.</span></div>
      </aside>
      <section className="template-editor">
        <div className="editor-heading">
          <div><input className="template-name-input" value={selected.name} onChange={(event) => update({ name: event.target.value })} aria-label="Название шаблона" /><span>Версия 8 · обновлён сегодня</span></div>
          <div><button type="button" className="button button-secondary" onClick={() => setPreview((value) => !value)}><Eye size={16} />{preview ? 'Редактор' : 'Предпросмотр'}</button><button type="button" className="button button-secondary" onClick={() => setTestOpen(true)}><Send size={16} />Тест</button><button type="button" className="button button-primary" onClick={() => showToast('Шаблон сохранён', `${selected.name} · новая версия`)}><Save size={16} />Сохранить</button></div>
        </div>
        <Field label="Тема письма"><input value={selected.subject} onChange={(event) => update({ subject: event.target.value })} /></Field>
        <div className="variable-row"><span>Переменные:</span>{['{{client.name}}', '{{ticket.id}}', '{{agent.name}}', '{{ticket.url}}'].map((variable) => <button key={variable} type="button" onClick={() => update({ body: `${selected.body}${selected.body.endsWith(' ') ? '' : ' '}${variable}` })}>{variable}</button>)}</div>
        {preview ? (
          <div className="email-preview">
            <div className="email-preview-brand"><span className="brand-mark small"><i /><i /><i /></span><strong>Helpdesk</strong></div>
            <h3>{selected.subject.replace('{{ticket.id}}', '1842')}</h3>
            <p>{selected.body.replaceAll('{{client.name}}', 'Анна').replaceAll('{{ticket.id}}', '1842').replaceAll('{{ticket.group}}', 'Поддержка продукта').replaceAll('{{agent.name}}', 'Алексей').replaceAll('{{ticket.url}}', 'https://support.company.ru/tickets/1842').replaceAll('{{sla.first_response}}', '15 минут')}</p>
            <div className="email-preview-footer">Вы получили это письмо, потому что создали обращение в службу поддержки.</div>
          </div>
        ) : <textarea className="template-body-editor" value={selected.body} onChange={(event) => update({ body: event.target.value })} aria-label="Текст шаблона" />}
      </section>
      <Modal open={testOpen} onOpenChange={setTestOpen} title="Тестовая отправка" description="Письмо будет сформировано с демонстрационными данными клиента и заявки.">
        <Field label="Email получателя"><input type="email" value={testEmail} onChange={(event) => setTestEmail(event.target.value)} /></Field>
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => setTestOpen(false)}>Отмена</button><button type="button" className="button button-primary" disabled={!testEmail.includes('@')} onClick={() => { setTestOpen(false); showToast('Тестовая отправка смоделирована', `${selected.name} → ${testEmail}`); }}><Send size={16} />Отправить демо</button></div>
      </Modal>
    </div>
  );
}

interface FormFieldData { id: string; label: string; type: 'text' | 'email' | 'textarea' | 'select' | 'file'; required: boolean }

function FormsStudio({ showToast }: { showToast: (title: string, description?: string) => void }) {
  const [fields, setFields] = useState<FormFieldData[]>([
    { id: 'name', label: 'Ваше имя', type: 'text', required: true },
    { id: 'email', label: 'Email для ответа', type: 'email', required: true },
    { id: 'topic', label: 'Тема обращения', type: 'select', required: true },
    { id: 'message', label: 'Опишите проблему', type: 'textarea', required: true },
    { id: 'file', label: 'Вложения', type: 'file', required: false },
  ]);
  const [newField, setNewField] = useState<FormFieldData['type']>('text');

  const addField = () => {
    const labels = { text: 'Новое текстовое поле', email: 'Дополнительный email', textarea: 'Дополнительное описание', select: 'Новый список', file: 'Дополнительное вложение' };
    setFields((current) => [...current, { id: `field-${Date.now()}`, label: labels[newField], type: newField, required: false }]);
  };

  return (
    <div className="forms-studio">
      <section className="form-builder-panel">
        <div className="editor-heading"><div><h2>Форма «Обращение в поддержку»</h2><span>Веб-сайт и клиентский портал · черновик</span></div><button type="button" className="button button-primary" onClick={() => showToast('Форма опубликована', 'Демо: новая версия доступна по ссылке')}><Check size={16} />Опубликовать</button></div>
        <div className="form-builder-columns">
          <div className="form-fields-editor">
            <div className="subsection-heading"><div><h3>Поля формы</h3><p>Название, обязательность и порядок</p></div><span>{fields.length}</span></div>
            {fields.map((field, index) => (
              <div className="form-field-row" key={field.id}>
                <span className="field-index">{String(index + 1).padStart(2, '0')}</span>
                <div><input value={field.label} onChange={(event) => setFields((current) => current.map((item) => item.id === field.id ? { ...item, label: event.target.value } : item))} aria-label={`Название поля ${index + 1}`} /><span>{({ text: 'Текст', email: 'Email', textarea: 'Многострочный текст', select: 'Список', file: 'Файл' })[field.type]}</span></div>
                <label className="required-check"><input type="checkbox" checked={field.required} onChange={() => setFields((current) => current.map((item) => item.id === field.id ? { ...item, required: !item.required } : item))} /><span>Обязательное</span></label>
                <IconButton label={`Удалить поле ${field.label}`} disabled={fields.length <= 1} onClick={() => setFields((current) => current.filter((item) => item.id !== field.id))}><Trash2 size={16} /></IconButton>
              </div>
            ))}
            <div className="add-field-row"><select value={newField} onChange={(event) => setNewField(event.target.value as FormFieldData['type'])} aria-label="Тип нового поля"><option value="text">Текстовое поле</option><option value="email">Email</option><option value="textarea">Многострочный текст</option><option value="select">Список</option><option value="file">Файл</option></select><button type="button" className="button button-secondary" onClick={addField}><Plus size={16} />Добавить поле</button></div>
            <div className="form-routing"><h3>Маршрутизация</h3><div className="config-inline-fields"><Field label="Группа"><select defaultValue="support"><option value="support">Первая линия</option><option value="payments">Платежи</option></select></Field><Field label="Приоритет"><select defaultValue="normal"><option value="normal">Средний</option><option value="high">Высокий</option></select></Field></div></div>
          </div>
          <div className="form-preview-wrap">
            <div className="preview-label"><Eye size={15} />Предпросмотр на сайте</div>
            <div className="public-form-preview">
              <div className="public-form-heading"><span className="brand-mark small"><i /><i /><i /></span><div><h3>Чем мы можем помочь?</h3><p>Опишите вопрос — ответ придёт на вашу почту.</p></div></div>
              {fields.map((field) => (
                <label key={field.id}><span>{field.label}{field.required && <b> *</b>}</span>{field.type === 'textarea' ? <textarea disabled rows={3} placeholder="Введите текст" /> : field.type === 'select' ? <select disabled><option>Выберите тему</option></select> : field.type === 'file' ? <span className="preview-file"><Plus size={14} />Прикрепить файл</span> : <input disabled type={field.type} placeholder={field.type === 'email' ? 'name@company.ru' : 'Введите значение'} />}</label>
              ))}
              <button type="button" onClick={() => showToast('Это предпросмотр формы', 'Публичная отправка доступна после публикации и подключения обработчика')}>Создать заявку</button>
              <small>Нажимая кнопку, вы соглашаетесь с политикой обработки данных.</small>
            </div>
            <button type="button" className="button button-secondary full-width" onClick={() => { copyText('<script src="https://support.company.ru/forms/main.js" async></script>'); showToast('Код встраивания скопирован'); }}><ClipboardCheck size={16} />Скопировать код встраивания</button>
          </div>
        </div>
      </section>
    </div>
  );
}

function ApiSettings({ showToast }: { showToast: (title: string, description?: string) => void }) {
  const [keys, setKeys] = useState([{ id: 'key1', name: 'ERP · интеграция заказов', prefix: 'hd_live_8f2••••', scope: 'tickets:read, tickets:write', created: '2 декабря 2026' }]);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [scope, setScope] = useState('tickets:read');
  const [webhookEnabled, setWebhookEnabled] = useState(true);
  const endpoint = 'https://support.company.ru/api/v1';
  const openApi = useMemo(() => JSON.stringify({ openapi: '3.1.0', info: { title: 'Helpdesk API', version: '1.0.0' }, servers: [{ url: endpoint }], paths: { '/tickets': { get: { summary: 'Список заявок' }, post: { summary: 'Создать заявку' } }, '/tickets/{id}': { get: { summary: 'Карточка заявки' } } } }, null, 2), []);

  return (
    <div className="api-settings">
      <section className="api-overview">
        <div><span className="api-hero-icon"><ServerCog size={24} /></span><div><h2>Helpdesk REST API <span>v1</span></h2><p>Версионированный доступ к заявкам, клиентам, сообщениям и событиям.</p></div></div>
        <button type="button" className="button button-secondary" onClick={() => downloadFile('helpdesk-openapi.json', openApi, 'application/json')}><FileCode2 size={16} />Скачать OpenAPI</button>
      </section>
      <div className="api-grid">
        <section className="api-panel">
          <div className="subsection-heading"><div><h3>Базовый адрес</h3><p>JSON · UTF-8 · OAuth 2.0 / токены</p></div><Globe2 size={19} /></div>
          <button type="button" className="code-copy" onClick={() => { copyText(endpoint); showToast('Адрес API скопирован'); }}><code>{endpoint}</code><Copy size={16} /></button>
          <div className="api-endpoint-list">
            {[['GET', '/tickets?status=open&assignee=me'], ['POST', '/tickets'], ['GET', '/tickets/{id}/messages']].map(([method, path]) => <div key={`${method}-${path}`}><span className={`http-method method-${method.toLowerCase()}`}>{method}</span><code>{path}</code></div>)}
          </div>
          <div className="api-features"><span><CheckCircle2 size={15} />Идемпотентность</span><span><CheckCircle2 size={15} />Rate limits</span><span><CheckCircle2 size={15} />Correlation ID</span></div>
        </section>
        <section className="api-panel">
          <div className="subsection-heading"><div><h3>Webhook подписка</h3><p>Подписанные события с повторной доставкой</p></div><Webhook size={19} /></div>
          <Field label="Endpoint"><input value="https://erp.company.ru/hooks/helpdesk" readOnly /></Field>
          <div className="webhook-status"><div><span className="live-dot" /><span><strong>{webhookEnabled ? 'Подписка активна' : 'Подписка приостановлена'}</strong><small>Последнее событие · 12:48:06</small></span></div><button type="button" role="switch" aria-checked={webhookEnabled} className={cx('switch', webhookEnabled && 'is-on')} onClick={() => setWebhookEnabled((value) => !value)}><span /></button></div>
          <div className="tag-list"><span>ticket.created</span><span>ticket.updated</span><span>message.created</span></div>
          <button type="button" className="button button-secondary full-width" onClick={() => showToast('Тестовое событие сформировано', 'Демо: webhook ticket.created · HTTP 200')}><Link2 size={16} />Отправить тестовое событие</button>
        </section>
      </div>
      <section className="api-panel token-panel">
        <div className="subsection-heading"><div><h3>Токены доступа</h3><p>Ограниченные права, срок действия и журнал использования</p></div><button type="button" className="button button-primary" onClick={() => setCreateOpen(true)}><KeyRound size={16} />Создать токен</button></div>
        <div className="token-table"><div className="token-table-head"><span>Название</span><span>Токен</span><span>Права</span><span>Создан</span><span /></div>{keys.map((key) => <div className="token-row" key={key.id}><strong>{key.name}</strong><code>{key.prefix}</code><span>{key.scope}</span><span>{key.created}</span><IconButton label={`Удалить токен ${key.name}`} onClick={() => { setKeys((current) => current.filter((item) => item.id !== key.id)); showToast('Токен отозван', key.name); }}><Trash2 size={16} /></IconButton></div>)}{keys.length === 0 && <div className="empty-state"><KeyRound size={25} /><strong>Токенов нет</strong><p>Создайте токен для первой интеграции.</p></div>}</div>
      </section>
      <Modal open={createOpen} onOpenChange={setCreateOpen} title="Новый токен доступа" description="В боевой системе полное значение токена показывается один раз сразу после создания.">
        <div className="form-stack"><Field label="Название"><input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="Например, CRM · синхронизация" /></Field><Field label="Права"><select value={scope} onChange={(event) => setScope(event.target.value)}><option value="tickets:read">tickets:read</option><option value="tickets:read, tickets:write">tickets:read, tickets:write</option><option value="clients:read">clients:read</option></select></Field><Field label="Срок действия"><select defaultValue="90"><option value="30">30 дней</option><option value="90">90 дней</option><option value="365">1 год</option></select></Field></div>
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => setCreateOpen(false)}>Отмена</button><button type="button" className="button button-primary" disabled={!name.trim()} onClick={() => { setKeys((current) => [...current, { id: `key-${Date.now()}`, name: name.trim(), prefix: 'hd_live_new••••', scope, created: '13 декабря 2026' }]); setCreateOpen(false); setName(''); showToast('Токен создан', 'Демонстрационный ключ добавлен в список'); }}><KeyRound size={16} />Создать</button></div>
      </Modal>
    </div>
  );
}
