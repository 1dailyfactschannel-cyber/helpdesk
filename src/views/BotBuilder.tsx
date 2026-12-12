import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  Bot,
  Braces,
  Check,
  CheckCircle2,
  ChevronRight,
  CirclePlay,
  Clock3,
  Code2,
  GitBranch,
  Globe2,
  GripVertical,
  Headphones,
  ListChecks,
  MessageSquareText,
  Minus,
  MousePointer2,
  Play,
  Plus,
  Rocket,
  Send,
  TicketCheck,
  Trash2,
  UserRound,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { ChannelIcon, Field, IconButton, Modal, cx } from '../components/Common';

type NodeType = 'trigger' | 'message' | 'question' | 'condition' | 'ticket' | 'handoff' | 'http';
interface BotNode {
  id: string;
  type: NodeType;
  title: string;
  subtitle: string;
  body: string;
  x: number;
  y: number;
  channels: ('Telegram' | 'MAX')[];
}

const nodeIcons: Record<NodeType, LucideIcon> = {
  trigger: Zap,
  message: MessageSquareText,
  question: ListChecks,
  condition: GitBranch,
  ticket: TicketCheck,
  handoff: Headphones,
  http: Globe2,
};

const palette: { type: NodeType; title: string; description: string; category: string }[] = [
  { type: 'trigger', title: 'Новое сообщение', description: 'Запуск сценария', category: 'Триггеры' },
  { type: 'message', title: 'Сообщение', description: 'Текст, медиа, кнопки', category: 'Коммуникации' },
  { type: 'question', title: 'Вопрос', description: 'Ответ в переменную', category: 'Коммуникации' },
  { type: 'condition', title: 'Условие', description: 'Ветвление по данным', category: 'Логика' },
  { type: 'ticket', title: 'Создать заявку', description: 'С полями и приоритетом', category: 'Helpdesk' },
  { type: 'handoff', title: 'Передать оператору', description: 'С сохранением контекста', category: 'Helpdesk' },
  { type: 'http', title: 'HTTP-запрос', description: 'Внешняя интеграция', category: 'Интеграции' },
];

const initialNodes: BotNode[] = [
  { id: 'start', type: 'trigger', title: 'Новое сообщение', subtitle: 'Первый контакт или /start', body: 'Запускать при первом сообщении клиента или команде /start.', x: 20, y: 64, channels: ['Telegram', 'MAX'] },
  { id: 'welcome', type: 'message', title: 'Приветствие', subtitle: 'Текст и быстрые ответы', body: 'Здравствуйте! Я помогу создать заявку или найду нужного специалиста.', x: 245, y: 64, channels: ['Telegram', 'MAX'] },
  { id: 'topic', type: 'question', title: 'Выбор темы', subtitle: 'Сохранить в {{topic}}', body: 'Что вас интересует? Заказ, оплата, доставка или другой вопрос.', x: 470, y: 64, channels: ['Telegram', 'MAX'] },
  { id: 'condition', type: 'condition', title: 'Нужна заявка?', subtitle: 'Если тема не решена ботом', body: 'Если ответ не найден в базе знаний или клиент выбрал оператора.', x: 245, y: 320, channels: ['Telegram', 'MAX'] },
  { id: 'create', type: 'ticket', title: 'Создать заявку', subtitle: 'Группа определяется темой', body: 'Создать заявку, связать клиента и скопировать историю диалога.', x: 470, y: 320, channels: ['Telegram', 'MAX'] },
  { id: 'handoff', type: 'handoff', title: 'Передать оператору', subtitle: 'Очередь «Первая линия»', body: 'Назначить первому свободному оператору и приостановить сценарий.', x: 470, y: 470, channels: ['Telegram', 'MAX'] },
];

const connections = [
  ['start', 'welcome'],
  ['welcome', 'topic'],
  ['topic', 'condition'],
  ['condition', 'create'],
  ['create', 'handoff'],
];

interface BotBuilderProps {
  showToast: (title: string, description?: string) => void;
}

export function BotBuilder({ showToast }: BotBuilderProps) {
  const [nodes, setNodes] = useState(initialNodes);
  const [selectedId, setSelectedId] = useState('welcome');
  const [zoom, setZoom] = useState(90);
  const [rightTab, setRightTab] = useState<'properties' | 'log'>('properties');
  const [emulatorOpen, setEmulatorOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishedVersion, setPublishedVersion] = useState<number | null>(11);
  const [version] = useState(12);
  const stageRef = useRef<HTMLDivElement>(null);
  const selected = nodes.find((node) => node.id === selectedId);

  const updateNode = (id: string, patch: Partial<BotNode>) => {
    setNodes((current) => current.map((node) => node.id === id ? { ...node, ...patch } : node));
    setPublishedVersion(null);
  };

  const addNode = (type: NodeType, position?: { x: number; y: number }) => {
    const definition = palette.find((item) => item.type === type)!;
    const id = `${type}-${Date.now()}`;
    const node: BotNode = {
      id,
      type,
      title: definition.title,
      subtitle: definition.description,
      body: definition.description,
      x: position?.x ?? 80 + (nodes.length % 3) * 270,
      y: position?.y ?? 250 + Math.floor(nodes.length / 3) * 80,
      channels: ['Telegram', 'MAX'],
    };
    setNodes((current) => [...current, node]);
    setSelectedId(id);
    setPublishedVersion(null);
    showToast('Блок добавлен', definition.title);
  };

  const dropNode = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const paletteType = event.dataTransfer.getData('application/helpdesk-block') as NodeType;
    const moveId = event.dataTransfer.getData('application/helpdesk-node');
    const bounds = stageRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const position = {
      x: Math.max(12, (event.clientX - bounds.left) / (zoom / 100) - 100),
      y: Math.max(12, (event.clientY - bounds.top) / (zoom / 100) - 36),
    };
    if (paletteType) addNode(paletteType, position);
    if (moveId) updateNode(moveId, position);
  };

  const removeSelected = () => {
    if (!selected) return;
    setNodes((current) => current.filter((node) => node.id !== selected.id));
    setSelectedId(nodes.find((node) => node.id !== selected.id)?.id || '');
    setPublishedVersion(null);
    showToast('Блок удалён', selected.title);
  };

  return (
    <div className="bot-builder view-container">
      <header className="view-header">
        <div>
          <div className="view-kicker"><Bot size={16} /> Автоматизация</div>
          <h1>Конструктор ботов</h1>
          <p>Первичная обработка · единый сценарий для Telegram и MAX</p>
        </div>
        <div className="view-actions">
          <span className={cx('version-badge', publishedVersion === version && 'is-published')}>
            {publishedVersion === version ? <CheckCircle2 size={15} /> : <Clock3 size={15} />}
            {publishedVersion === version ? `Опубликовано · v${version}` : `Черновик · v${version}`}
          </span>
          <button type="button" className="button button-secondary" onClick={() => setEmulatorOpen(true)}><CirclePlay size={17} />Эмулятор</button>
          <button type="button" className="button button-primary" disabled={nodes.length < 3} onClick={() => setPublishOpen(true)}><Rocket size={17} />Опубликовать</button>
        </div>
      </header>

      <div className="builder-layout">
        <aside className="block-palette" aria-label="Библиотека блоков">
          <div className="panel-heading"><div><h2>Блоки</h2><p>Перетащите на схему</p></div><MousePointer2 size={17} /></div>
          <div className="palette-scroll">
            {[...new Set(palette.map((item) => item.category))].map((category) => (
              <div className="palette-group" key={category}>
                <h3>{category}</h3>
                {palette.filter((item) => item.category === category).map((item) => {
                  const Icon = nodeIcons[item.type];
                  return (
                    <button
                      key={item.type}
                      type="button"
                      className="palette-item"
                      draggable
                      onDragStart={(event) => event.dataTransfer.setData('application/helpdesk-block', item.type)}
                      onClick={() => addNode(item.type)}
                    >
                      <Icon size={17} /><span><strong>{item.title}</strong><small>{item.description}</small></span><Plus size={15} />
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="palette-note"><Braces size={16} /><span>Произвольный код запрещён. HTTP-блоки используют список разрешённых адресов.</span></div>
        </aside>

        <section className="flow-editor" aria-label="Схема сценария">
          <div className="flow-toolbar">
            <div><strong>Схема сценария</strong><span>{nodes.length} блоков · {connections.filter(([from, to]) => nodes.some((n) => n.id === from) && nodes.some((n) => n.id === to)).length} связей</span></div>
            <div className="flow-toolbar-actions">
              <button type="button" className="validation-button" onClick={() => showToast('Проверка завершена', nodes.every((node) => node.title.trim()) ? 'Связи и обязательные поля заполнены' : 'Есть блоки без названия')}><Check size={15} />Проверить</button>
              <div className="zoom-control">
                <IconButton label="Уменьшить схему" disabled={zoom <= 60} onClick={() => setZoom((value) => Math.max(60, value - 10))}><Minus size={15} /></IconButton>
                <button type="button" onClick={() => setZoom(90)}>{zoom}%</button>
                <IconButton label="Увеличить схему" disabled={zoom >= 120} onClick={() => setZoom((value) => Math.min(120, value + 10))}><Plus size={15} /></IconButton>
              </div>
            </div>
          </div>
          <div className="flow-viewport">
            <div
              className="flow-stage"
              ref={stageRef}
              onDragOver={(event) => event.preventDefault()}
              onDrop={dropNode}
              style={{ transform: `scale(${zoom / 100})` }}
            >
              <svg className="flow-lines" width="700" height="650" viewBox="0 0 700 650" aria-hidden="true">
                {connections.map(([fromId, toId]) => {
                  const from = nodes.find((node) => node.id === fromId);
                  const to = nodes.find((node) => node.id === toId);
                  if (!from || !to) return null;
                  const x1 = from.x + 100;
                  const y1 = from.y + 78;
                  const x2 = to.x + 100;
                  const y2 = to.y;
                  const horizontalX1 = from.x + 200;
                  const horizontalX2 = to.x;
                  const horizontalMid = (horizontalX1 + horizontalX2) / 2;
                  const path = Math.abs(y2 - y1) < 30
                    ? `M ${horizontalX1} ${from.y + 38} C ${horizontalMid} ${from.y + 38}, ${horizontalMid} ${to.y + 38}, ${horizontalX2} ${to.y + 38}`
                    : `M ${x1} ${y1} C ${x1} ${y1 + 90}, ${x2} ${y2 - 90}, ${x2} ${y2}`;
                  return <path key={`${fromId}-${toId}`} d={path} markerEnd="url(#arrow)" />;
                })}
                <defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker></defs>
              </svg>
              {nodes.map((node) => {
                const Icon = nodeIcons[node.type];
                return (
                  <div
                    key={node.id}
                    className={cx('flow-node', `node-${node.type}`, selectedId === node.id && 'is-selected')}
                    style={{ left: node.x, top: node.y }}
                    role="button"
                    tabIndex={0}
                    aria-label={`Блок ${node.title}`}
                    draggable
                    onDragStart={(event) => event.dataTransfer.setData('application/helpdesk-node', node.id)}
                    onClick={() => setSelectedId(node.id)}
                    onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') setSelectedId(node.id); }}
                  >
                    <div className="flow-node-top"><span className="node-icon"><Icon size={17} /></span><GripVertical size={15} className="node-grip" /></div>
                    <strong>{node.title}</strong>
                    <span>{node.subtitle}</span>
                    <div className="node-channels">{node.channels.map((channel) => <ChannelIcon key={channel} channel={channel} />)}</div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="flow-footer"><span><span className="live-dot" />Автосохранение черновика</span><span>Выберите блок, чтобы изменить параметры</span></div>
        </section>

        <aside className="properties-panel" aria-label="Параметры сценария">
          <div className="properties-tabs" role="tablist" aria-label="Панель сценария">
            <button type="button" role="tab" aria-selected={rightTab === 'properties'} className={rightTab === 'properties' ? 'is-active' : ''} onClick={() => setRightTab('properties')}>Свойства</button>
            <button type="button" role="tab" aria-selected={rightTab === 'log'} className={rightTab === 'log' ? 'is-active' : ''} onClick={() => setRightTab('log')}>Журнал <span>4</span></button>
          </div>
          {rightTab === 'properties' ? selected ? (
            <div className="properties-content">
              <div className="selected-node-label">{(() => { const Icon = nodeIcons[selected.type]; return <Icon size={18} />; })()}<span>Выбранный блок</span><code>#{selected.id.split('-')[0]}</code></div>
              <Field label="Название блока">
                <input value={selected.title} onChange={(event) => updateNode(selected.id, { title: event.target.value })} />
              </Field>
              <Field label="Текст или правило" hint="Можно использовать переменные: {{client.name}}, {{topic}}, {{ticket.id}}">
                <textarea rows={6} value={selected.body} onChange={(event) => updateNode(selected.id, { body: event.target.value, subtitle: event.target.value.slice(0, 52) || 'Без описания' })} />
              </Field>
              {selected.type === 'http' && <Field label="URL запроса" hint="Только HTTPS из списка разрешённых адресов"><input placeholder="https://api.example.ru/order" /></Field>}
              <div className="field">
                <span className="field-label">Каналы выполнения</span>
                <div className="channel-checkboxes">
                  {(['Telegram', 'MAX'] as const).map((channel) => (
                    <label key={channel} className={selected.channels.includes(channel) ? 'is-checked' : ''}>
                      <input
                        type="checkbox"
                        checked={selected.channels.includes(channel)}
                        onChange={() => updateNode(selected.id, {
                          channels: selected.channels.includes(channel)
                            ? selected.channels.filter((item) => item !== channel)
                            : [...selected.channels, channel],
                        })}
                      />
                      <ChannelIcon channel={channel} label />
                      <Check size={14} />
                    </label>
                  ))}
                </div>
              </div>
              <div className="property-info"><Clock3 size={15} /><span>Тайм-аут шага</span><strong>30 сек</strong></div>
              <div className="property-info"><GitBranch size={15} /><span>При ошибке</span><strong>Передать оператору</strong></div>
              <button type="button" className="button button-danger-ghost full-width" onClick={removeSelected}><Trash2 size={16} />Удалить блок</button>
            </div>
          ) : (
            <div className="empty-state"><MousePointer2 size={26} /><strong>Выберите блок</strong><p>Его настройки появятся здесь.</p></div>
          ) : (
            <div className="execution-log">
              <div className="log-summary"><Code2 size={18} /><div><strong>Тест #248</strong><span>Сегодня, 12:42 · 1,8 сек</span></div><span className="log-success">Успешно</span></div>
              {[
                ['12:42:18.104', 'Новое сообщение', 'Получено событие MAX'],
                ['12:42:18.221', 'Приветствие', 'Сообщение отправлено'],
                ['12:42:19.008', 'Выбор темы', 'Получено «Заказ»'],
                ['12:42:19.542', 'Создать заявку', 'Создана заявка #1842'],
              ].map(([time, title, text]) => (
                <div className="log-row" key={time}><time>{time}</time><span className="log-line" /><div><strong>{title}</strong><span>{text}</span></div><ChevronRight size={14} /></div>
              ))}
            </div>
          )}
        </aside>
      </div>

      <Modal open={publishOpen} onOpenChange={setPublishOpen} title={`Опубликовать версию ${version}?`} description="Новые диалоги начнут использовать эту версию. Активные диалоги останутся на предыдущей версии сценария.">
        <div className="publish-summary">
          <div><CheckCircle2 size={18} /><span>Проверка схемы</span><strong>Ошибок нет</strong></div>
          <div><MessageSquareText size={18} /><span>Каналы</span><strong>Telegram · MAX</strong></div>
          <div><GitBranch size={18} /><span>Изменения</span><strong>{nodes.length} блоков</strong></div>
        </div>
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" onClick={() => setPublishOpen(false)}>Отмена</button>
          <button type="button" className="button button-primary" onClick={() => { setPublishedVersion(version); setPublishOpen(false); showToast(`Версия ${version} опубликована`, 'Демонстрация: сценарий активен для новых диалогов'); }}><Rocket size={16} />Опубликовать</button>
        </div>
      </Modal>

      <BotEmulator open={emulatorOpen} onOpenChange={setEmulatorOpen} />
    </div>
  );
}

interface EmulatorMessage { id: number; kind: 'bot' | 'user'; text: string }

function BotEmulator({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [messages, setMessages] = useState<EmulatorMessage[]>([]);
  const [step, setStep] = useState<'topic' | 'order' | 'done'>('topic');
  const [order, setOrder] = useState('');

  useEffect(() => {
    if (open) {
      setMessages([{ id: 1, kind: 'bot', text: 'Здравствуйте! Я помогу создать заявку или найду нужного специалиста. Что вас интересует?' }]);
      setStep('topic');
      setOrder('');
    }
  }, [open]);

  const choose = (choice: string) => {
    const next: EmulatorMessage[] = [{ id: Date.now(), kind: 'user', text: choice }];
    if (choice === 'Проблема с заказом') {
      next.push({ id: Date.now() + 1, kind: 'bot', text: 'Понял вас. Укажите номер заказа — я проверю информацию и при необходимости создам заявку.' });
      setStep('order');
    } else {
      next.push({ id: Date.now() + 1, kind: 'bot', text: 'Передаю диалог оператору первой линии. История переписки и выбранная тема сохранятся в заявке.' });
      setStep('done');
    }
    setMessages((current) => [...current, ...next]);
  };

  const submitOrder = () => {
    if (!order.trim()) return;
    setMessages((current) => [
      ...current,
      { id: Date.now(), kind: 'user', text: order.trim() },
      { id: Date.now() + 1, kind: 'bot', text: `Заявка по заказу ${order.trim()} создана. Номер обращения — #1850. Оператор увидит весь контекст диалога.` },
    ]);
    setOrder('');
    setStep('done');
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Эмулятор диалога" description="Проверка сценария «Первичная обработка» без отправки сообщений в реальные каналы." className="emulator-dialog">
      <div className="emulator-channel-row"><span>Тестовый канал</span><span><ChannelIcon channel="Telegram" label /><ChannelIcon channel="MAX" label /></span></div>
      <div className="emulator-chat">
        {messages.map((message) => (
          <div key={message.id} className={cx('emulator-message', message.kind === 'user' && 'is-user')}>
            {message.kind === 'bot' ? <span className="avatar avatar-sm avatar-bot"><Bot size={14} /></span> : <span className="avatar avatar-sm"><UserRound size={14} /></span>}
            <p>{message.text}</p>
          </div>
        ))}
      </div>
      {step === 'topic' && (
        <div className="emulator-options">
          {['Проблема с заказом', 'Вопрос по оплате', 'Нужен оператор'].map((choice) => <button type="button" key={choice} onClick={() => choose(choice)}>{choice}</button>)}
        </div>
      )}
      {step === 'order' && (
        <div className="emulator-input">
          <input autoFocus value={order} onChange={(event) => setOrder(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') submitOrder(); }} placeholder="Например, 82914" aria-label="Номер заказа" />
          <button type="button" className="button button-primary" disabled={!order.trim()} onClick={submitOrder}><Send size={16} />Отправить</button>
        </div>
      )}
      {step === 'done' && <div className="emulator-complete"><CheckCircle2 size={18} /><span>Сценарий завершён · журнал исполнения сохранён</span><button type="button" onClick={() => { setMessages([{ id: 1, kind: 'bot', text: 'Здравствуйте! Что вас интересует?' }]); setStep('topic'); }}><Play size={14} />Повторить</button></div>}
    </Modal>
  );
}
