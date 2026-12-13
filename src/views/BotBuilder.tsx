import { useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  Bot,
  Braces,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CirclePlay,
  Clock3,
  GitBranch,
  GripVertical,
  Headphones,
  History,
  ListChecks,
  LoaderCircle,
  MessageSquareText,
  Minus,
  MousePointer2,
  Play,
  Plus,
  Rocket,
  Save,
  Send,
  TicketCheck,
  Trash2,
  UserRound,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { trpc } from '../providers/trpc';
import { ChannelIcon, Field, IconButton, Modal } from '../components/Common';
import { cx } from '../lib/utils';
import type {
  BotDetail,
  BotEdge,
  BotGraph,
  BotNode,
  BotNodeType,
  BotRuntimeInput,
  EmulatorSession,
} from '@contracts/bots';
import { PRIORITIES } from '@contracts/helpdesk';

const nodeIcons: Record<BotNodeType, LucideIcon> = {
  trigger: Zap,
  message: MessageSquareText,
  question: ListChecks,
  condition: GitBranch,
  ticket: TicketCheck,
  handoff: Headphones,
};

const palette: { type: BotNodeType; title: string; description: string; category: string }[] = [
  { type: 'trigger', title: 'Новый диалог', description: 'Первый контакт или /start', category: 'Триггеры' },
  { type: 'message', title: 'Сообщение', description: 'Текст с переменными', category: 'Коммуникации' },
  { type: 'question', title: 'Вопрос и кнопки', description: 'Ответ в переменную', category: 'Коммуникации' },
  { type: 'condition', title: 'Условие', description: 'Ветки «Да» и «Нет»', category: 'Логика' },
  { type: 'ticket', title: 'Настроить заявку', description: 'Приоритет и заметка', category: 'Helpdesk' },
  { type: 'handoff', title: 'Передать оператору', description: 'Остановить сценарий', category: 'Helpdesk' },
];

interface DraftState {
  botId: number;
  name: string;
  graph: BotGraph;
  revision: number;
}

function makeNode(type: BotNodeType, index: number): BotNode {
  const base = {
    id: `${type}-${crypto.randomUUID().slice(0, 8)}`,
    title: palette.find((item) => item.type === type)?.title ?? 'Новый блок',
    x: 60 + (index % 4) * 226,
    y: 250 + Math.floor(index / 4) * 160,
  };
  if (type === 'trigger') return { ...base, type, command: '/start' };
  if (type === 'message') return { ...base, type, text: 'Новое сообщение клиенту.' };
  if (type === 'question') return { ...base, type, text: 'Уточните, пожалуйста, ваш вопрос.', variable: `answer${index}` };
  if (type === 'condition') return { ...base, type, variable: 'topic', operator: 'exists', value: '' };
  if (type === 'ticket') return { ...base, type, priority: 'Средний', note: 'Добавить контекст бота в заявку: {{topic}}' };
  return { ...base, type: 'handoff', title: 'Передать оператору', text: 'Передаю диалог оператору. Контекст сохранён.' };
}

function nodeSubtitle(node: BotNode) {
  if (node.type === 'trigger') return node.command;
  if (node.type === 'message' || node.type === 'question' || node.type === 'handoff') return node.text;
  if (node.type === 'condition') return `${node.variable} · ${node.operator} ${node.value}`.trim();
  return `${node.priority} · ${node.note}`;
}

function edgePath(from: BotNode, to: BotNode) {
  const x1 = from.x + 200;
  const y1 = from.y + 42;
  const x2 = to.x;
  const y2 = to.y + 42;
  if (Math.abs(to.y - from.y) < 50 && to.x >= from.x) {
    const middle = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${middle} ${y1}, ${middle} ${y2}, ${x2} ${y2}`;
  }
  const startX = from.x + 100;
  const startY = from.y + 88;
  const endX = to.x + 100;
  const endY = to.y;
  return `M ${startX} ${startY} C ${startX} ${startY + 80}, ${endX} ${endY - 80}, ${endX} ${endY}`;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Не удалось выполнить действие';
}

interface BotBuilderProps {
  showToast: (title: string, description?: string) => void;
}

export function BotBuilder({ showToast }: BotBuilderProps) {
  const utils = trpc.useUtils();
  const workspace = trpc.bots.workspace.useQuery();
  const [botId, setBotId] = useState<number | null>(null);
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [dirty, setDirty] = useState(false);
  const [selectedId, setSelectedId] = useState('welcome');
  const [zoom, setZoom] = useState(90);
  const [rightTab, setRightTab] = useState<'properties' | 'versions' | 'log'>('properties');
  const [emulatorOpen, setEmulatorOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [rollbackVersion, setRollbackVersion] = useState<number | null>(null);
  const [issues, setIssues] = useState<string[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const [expandedLog, setExpandedLog] = useState<number | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!workspace.data?.bots.length) return;
    if (botId === null || !workspace.data.bots.some((bot) => bot.id === botId)) setBotId(workspace.data.bots[0].id);
  }, [workspace.data, botId]);

  const detail = trpc.bots.detail.useQuery({ botId: botId ?? 0 }, { enabled: botId !== null });

  useEffect(() => {
    if (!detail.data || (dirty && draft?.botId === detail.data.bot.id)) return;
    setDraft({
      botId: detail.data.bot.id,
      name: detail.data.bot.name,
      graph: structuredClone(detail.data.graph),
      revision: detail.data.bot.draftRevision,
    });
    setDirty(false);
    setIssues([]);
    setActionError(null);
    setSelectedId((current) => detail.data.graph.nodes.some((node) => node.id === current) ? current : detail.data.graph.nodes[0]?.id ?? '');
  }, [detail.data, dirty, draft?.botId]);

  const applyDetail = (value: BotDetail) => {
    utils.bots.detail.setData({ botId: value.bot.id }, value);
    setDraft({ botId: value.bot.id, name: value.bot.name, graph: structuredClone(value.graph), revision: value.bot.draftRevision });
    setDirty(false);
    setActionError(null);
    setIssues([]);
    void utils.bots.workspace.invalidate();
  };

  const save = trpc.bots.save.useMutation({
    onSuccess: (value) => {
      applyDetail(value);
      showToast('Черновик сохранён', `Ревизия ${value.bot.draftRevision}`);
    },
    onError: (error) => setActionError(errorText(error)),
  });
  const publish = trpc.bots.publish.useMutation({
    onSuccess: ({ detail: value, publishedVersion }) => {
      applyDetail(value);
      setPublishOpen(false);
      showToast(`Версия ${publishedVersion} опубликована`, 'Новые диалоги используют её; активные остаются на своей версии.');
    },
    onError: (error) => { setActionError(errorText(error)); setPublishOpen(false); },
  });
  const rollback = trpc.bots.rollback.useMutation({
    onSuccess: (value) => {
      applyDetail(value);
      setRollbackVersion(null);
      showToast('Версия восстановлена', 'Она применена к черновику и новым диалогам.');
    },
    onError: (error) => { setActionError(errorText(error)); setRollbackVersion(null); },
  });

  const selected = draft?.graph.nodes.find((node) => node.id === selectedId);
  const selectedBot = workspace.data?.bots.find((bot) => bot.id === botId);
  const dimensions = useMemo(() => ({
    width: Math.max(1200, ...(draft?.graph.nodes.map((node) => node.x + 260) ?? [1200])),
    height: Math.max(650, ...(draft?.graph.nodes.map((node) => node.y + 180) ?? [650])),
  }), [draft?.graph.nodes]);

  const updateDraft = (recipe: (current: DraftState) => DraftState) => {
    setDraft((current) => current ? recipe(current) : current);
    setDirty(true);
    setIssues([]);
    setActionError(null);
  };
  const updateNode = (id: string, patch: Partial<BotNode>) => updateDraft((current) => ({
    ...current,
    graph: { ...current.graph, nodes: current.graph.nodes.map((node) => node.id === id ? { ...node, ...patch } as BotNode : node) },
  }));
  const updateEdge = (id: string, patch: Partial<BotEdge>) => updateDraft((current) => ({
    ...current,
    graph: { ...current.graph, edges: current.graph.edges.map((edge) => edge.id === id ? { ...edge, ...patch } : edge) },
  }));

  const addNode = (type: BotNodeType, position?: { x: number; y: number }) => {
    if (!draft) return;
    const node = { ...makeNode(type, draft.graph.nodes.length), ...position } as BotNode;
    updateDraft((current) => ({ ...current, graph: { ...current.graph, nodes: [...current.graph.nodes, node] } }));
    setSelectedId(node.id);
    setRightTab('properties');
  };

  const dropNode = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!draft) return;
    const paletteType = event.dataTransfer.getData('application/helpdesk-block') as BotNodeType;
    const moveId = event.dataTransfer.getData('application/helpdesk-node');
    const viewport = stageRef.current?.parentElement;
    const bounds = stageRef.current?.getBoundingClientRect();
    if (!bounds || !viewport) return;
    const scale = zoom / 100;
    const position = {
      x: Math.max(12, (event.clientX - bounds.left) / scale - 100),
      y: Math.max(12, (event.clientY - bounds.top) / scale - 36),
    };
    if (paletteType) addNode(paletteType, position);
    if (moveId) updateNode(moveId, position);
  };

  const removeSelected = () => {
    if (!selected || selected.type === 'trigger') return;
    updateDraft((current) => ({
      ...current,
      graph: {
        nodes: current.graph.nodes.filter((node) => node.id !== selected.id),
        edges: current.graph.edges.filter((edge) => edge.from !== selected.id && edge.to !== selected.id),
      },
    }));
    setSelectedId(draft?.graph.nodes.find((node) => node.id !== selected.id)?.id ?? '');
  };

  const addEdge = () => {
    if (!draft || !selected) return;
    const target = draft.graph.nodes.find((node) => node.id !== selected.id && !draft.graph.edges.some((edge) => edge.from === selected.id && edge.to === node.id));
    if (!target) return;
    const edge: BotEdge = {
      id: `e-${crypto.randomUUID().slice(0, 8)}`,
      from: selected.id,
      to: target.id,
      label: selected.type === 'question' ? 'Новый вариант' : undefined,
      branch: selected.type === 'condition'
        ? draft.graph.edges.some((item) => item.from === selected.id && item.branch === 'true') ? 'false' : 'true'
        : undefined,
    };
    updateDraft((current) => ({ ...current, graph: { ...current.graph, edges: [...current.graph.edges, edge] } }));
  };

  const validate = async () => {
    if (!draft) return false;
    setValidating(true);
    setActionError(null);
    try {
      const result = await utils.bots.validate.fetch({ graph: draft.graph });
      setIssues(result.map((issue) => issue.message));
      showToast(result.length ? 'Нужны исправления' : 'Схема проверена', result.length ? `Найдено проблем: ${result.length}` : 'Обязательные поля и связи заполнены.');
      return result.length === 0;
    } catch (error) {
      setActionError(errorText(error));
      return false;
    } finally {
      setValidating(false);
    }
  };

  const chooseBot = (id: number) => {
    if (id === botId) return;
    if (dirty && !window.confirm('Переключить бота без сохранения текущего черновика?')) return;
    setDirty(false);
    setDraft(null);
    setBotId(id);
    setActionError(null);
  };

  if (workspace.isLoading || (botId !== null && detail.isLoading) || (botId !== null && !draft)) {
    return <div className="view-container workspace-feedback"><LoaderCircle className="spin" size={22} /><strong>Загружаем сценарии ботов</strong><p>Черновики, версии и журнал выполнения загружаются с сервера.</p></div>;
  }
  if (workspace.error || detail.error || !draft || !selectedBot) {
    return <div className="view-container workspace-feedback is-error"><Bot size={24} /><strong>Не удалось загрузить конструктор</strong><p>{errorText(workspace.error ?? detail.error)}</p><button type="button" className="button button-secondary" onClick={() => { void workspace.refetch(); void detail.refetch(); }}>Повторить</button></div>;
  }

  return (
    <div className="bot-builder view-container">
      <header className="view-header">
        <div>
          <div className="view-kicker"><Bot size={16} /> Автоматизация</div>
          <h1>Конструктор ботов</h1>
          <p>Версионируемые сценарии · общий runtime для Telegram и MAX</p>
        </div>
        <div className="view-actions">
          <span className={cx('version-badge', !dirty && !selectedBot.hasUnpublishedChanges && selectedBot.publishedVersion !== null && 'is-published')}>
            {!dirty && !selectedBot.hasUnpublishedChanges && selectedBot.publishedVersion !== null ? <CheckCircle2 size={15} /> : <Clock3 size={15} />}
            {selectedBot.publishedVersion === null ? 'Не опубликован' : dirty || selectedBot.hasUnpublishedChanges ? `Черновик · опубликована v${selectedBot.publishedVersion}` : `Опубликовано · v${selectedBot.publishedVersion}`}
          </span>
          <button type="button" className="button button-secondary" disabled={save.isPending || !dirty} onClick={() => save.mutate({ botId: draft.botId, expectedRevision: draft.revision, name: draft.name, graph: draft.graph })}><Save size={16} />{save.isPending ? 'Сохраняем…' : 'Сохранить'}</button>
          <button type="button" className="button button-secondary" disabled={dirty} title={dirty ? 'Сохраните черновик перед тестом' : undefined} onClick={() => setEmulatorOpen(true)}><CirclePlay size={17} />Эмулятор</button>
          <button type="button" className="button button-primary" disabled={dirty || publish.isPending} title={dirty ? 'Сохраните черновик перед публикацией' : undefined} onClick={() => { void validate().then((valid) => { if (valid) setPublishOpen(true); }); }}><Rocket size={17} />Опубликовать</button>
        </div>
      </header>

      <div className="bot-workspace-bar">
        <div className="section-tabs" role="tablist" aria-label="Канал бота">
          {workspace.data?.bots.map((bot) => <button key={bot.id} type="button" role="tab" aria-selected={bot.id === botId} className={bot.id === botId ? 'is-active' : ''} onClick={() => chooseBot(bot.id)}><ChannelIcon channel={bot.provider} label /><span>{bot.activeSessions} активных</span></button>)}
        </div>
        <label className="bot-name-field"><span>Название сценария</span><input value={draft.name} onChange={(event) => updateDraft((current) => ({ ...current, name: event.target.value }))} /></label>
        <span className="draft-revision">Ревизия {draft.revision}{dirty ? ' · есть несохранённые изменения' : ' · синхронизирована'}</span>
      </div>

      {actionError && <div className="builder-alert is-error" role="alert"><X size={16} /><span>{actionError}</span><button type="button" onClick={() => { setDirty(false); void detail.refetch(); }}>Загрузить серверную версию</button><IconButton label="Скрыть ошибку" onClick={() => setActionError(null)}><X size={14} /></IconButton></div>}
      {issues.length > 0 && <div className="builder-alert is-warning" role="status"><GitBranch size={16} /><div><strong>Проверка схемы</strong>{issues.map((issue) => <span key={issue}>{issue}</span>)}</div><IconButton label="Скрыть результат" onClick={() => setIssues([])}><X size={14} /></IconButton></div>}

      <div className="builder-layout">
        <aside className="block-palette" aria-label="Библиотека блоков">
          <div className="panel-heading"><div><h2>Блоки</h2><p>Перетащите или нажмите</p></div><MousePointer2 size={17} /></div>
          <div className="palette-scroll">
            {[...new Set(palette.map((item) => item.category))].map((category) => (
              <div className="palette-group" key={category}>
                <h3>{category}</h3>
                {palette.filter((item) => item.category === category).map((item) => {
                  const Icon = nodeIcons[item.type];
                  const triggerExists = item.type === 'trigger' && draft.graph.nodes.some((node) => node.type === 'trigger');
                  return <button key={item.type} type="button" className="palette-item" draggable={!triggerExists} disabled={triggerExists} onDragStart={(event) => event.dataTransfer.setData('application/helpdesk-block', item.type)} onClick={() => addNode(item.type)}><Icon size={17} /><span><strong>{item.title}</strong><small>{item.description}</small></span><Plus size={15} /></button>;
                })}
              </div>
            ))}
          </div>
          <div className="palette-note"><Braces size={16} /><span>Только декларативные блоки. Произвольный код запрещён, автоматические цепочки ограничены 40 шагами.</span></div>
        </aside>

        <section className="flow-editor" aria-label="Схема сценария">
          <div className="flow-toolbar">
            <div><strong>Схема сценария</strong><span>{draft.graph.nodes.length} блоков · {draft.graph.edges.length} связей</span></div>
            <div className="flow-toolbar-actions">
              <button type="button" className="validation-button" disabled={validating} onClick={() => void validate()}>{validating ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />}Проверить</button>
              <div className="zoom-control">
                <IconButton label="Уменьшить схему" disabled={zoom <= 60} onClick={() => setZoom((value) => Math.max(60, value - 10))}><Minus size={15} /></IconButton>
                <button type="button" onClick={() => setZoom(90)}>{zoom}%</button>
                <IconButton label="Увеличить схему" disabled={zoom >= 120} onClick={() => setZoom((value) => Math.min(120, value + 10))}><Plus size={15} /></IconButton>
              </div>
            </div>
          </div>
          <div className="flow-viewport">
            <div className="flow-stage" ref={stageRef} onDragOver={(event) => event.preventDefault()} onDrop={dropNode} style={{ transform: `scale(${zoom / 100})`, width: dimensions.width, height: dimensions.height }}>
              <svg className="flow-lines" width={dimensions.width} height={dimensions.height} viewBox={`0 0 ${dimensions.width} ${dimensions.height}`} aria-hidden="true">
                {draft.graph.edges.map((edge) => {
                  const from = draft.graph.nodes.find((node) => node.id === edge.from);
                  const to = draft.graph.nodes.find((node) => node.id === edge.to);
                  if (!from || !to) return null;
                  const label = edge.label ?? (edge.branch === 'true' ? 'Да' : edge.branch === 'false' ? 'Нет' : '');
                  return <g key={edge.id}><path d={edgePath(from, to)} markerEnd="url(#arrow)" />{label && <text x={(from.x + to.x) / 2 + 100} y={(from.y + to.y) / 2 + 28}>{label}</text>}</g>;
                })}
                <defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker></defs>
              </svg>
              {draft.graph.nodes.map((node) => {
                const Icon = nodeIcons[node.type];
                return <div key={node.id} className={cx('flow-node', `node-${node.type}`, selectedId === node.id && 'is-selected')} style={{ left: node.x, top: node.y }} role="button" tabIndex={0} aria-label={`Блок ${node.title}`} draggable onDragStart={(event) => event.dataTransfer.setData('application/helpdesk-node', node.id)} onClick={() => setSelectedId(node.id)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedId(node.id); } }}>
                  <div className="flow-node-top"><span className="node-icon"><Icon size={17} /></span><GripVertical size={15} className="node-grip" /></div>
                  <strong>{node.title}</strong><span>{nodeSubtitle(node)}</span><div className="node-channels"><ChannelIcon channel={selectedBot.provider} /></div>
                </div>;
              })}
            </div>
          </div>
          <div className="flow-footer"><span><span className={cx('live-dot', dirty && 'is-dirty')} />{dirty ? 'Локальный черновик — сохраните изменения' : 'Черновик синхронизирован с сервером'}</span><span>Связи и кнопки настраиваются в свойствах блока</span></div>
        </section>

        <aside className="properties-panel" aria-label="Параметры сценария">
          <div className="properties-tabs" role="tablist" aria-label="Панель сценария">
            <button type="button" role="tab" aria-selected={rightTab === 'properties'} className={rightTab === 'properties' ? 'is-active' : ''} onClick={() => setRightTab('properties')}>Свойства</button>
            <button type="button" role="tab" aria-selected={rightTab === 'versions'} className={rightTab === 'versions' ? 'is-active' : ''} onClick={() => setRightTab('versions')}>Версии <span>{detail.data?.versions.length ?? 0}</span></button>
            <button type="button" role="tab" aria-selected={rightTab === 'log'} className={rightTab === 'log' ? 'is-active' : ''} onClick={() => setRightTab('log')}>Журнал <span>{detail.data?.logs.length ?? 0}</span></button>
          </div>
          {rightTab === 'properties' && (selected ? <div className="properties-content">
            <div className="selected-node-label">{(() => { const Icon = nodeIcons[selected.type]; return <Icon size={18} />; })()}<span>Выбранный блок</span><code>#{selected.id}</code></div>
            <Field label="Название блока"><input value={selected.title} onChange={(event) => updateNode(selected.id, { title: event.target.value })} /></Field>
            {selected.type === 'trigger' && <Field label="Команда запуска" hint="Первое сообщение также запускает новый диалог."><input value={selected.command} onChange={(event) => updateNode(selected.id, { command: event.target.value })} /></Field>}
            {(selected.type === 'message' || selected.type === 'question' || selected.type === 'handoff') && <Field label="Текст сообщения" hint="Переменные: {{contact}}, {{ticketId}}, {{topic}} и свои переменные вопросов."><textarea rows={5} value={selected.text} onChange={(event) => updateNode(selected.id, { text: event.target.value })} /></Field>}
            {selected.type === 'question' && <Field label="Сохранить ответ в переменную"><input value={selected.variable} onChange={(event) => updateNode(selected.id, { variable: event.target.value })} /></Field>}
            {selected.type === 'condition' && <>
              <Field label="Переменная условия"><input value={selected.variable} onChange={(event) => updateNode(selected.id, { variable: event.target.value })} /></Field>
              <Field label="Оператор"><select value={selected.operator} onChange={(event) => updateNode(selected.id, { operator: event.target.value as typeof selected.operator })}><option value="equals">Равно</option><option value="contains">Содержит</option><option value="exists">Заполнено</option></select></Field>
              {selected.operator !== 'exists' && <Field label="Значение"><input value={selected.value} onChange={(event) => updateNode(selected.id, { value: event.target.value })} /></Field>}
            </>}
            {selected.type === 'ticket' && <>
              <Field label="Приоритет существующей заявки"><select value={selected.priority} onChange={(event) => updateNode(selected.id, { priority: event.target.value as typeof selected.priority })}>{PRIORITIES.map((priority) => <option key={priority}>{priority}</option>)}</select></Field>
              <Field label="Системная заметка" hint="Заявка уже создана канальным входящим сообщением; блок не создаёт дубликат."><textarea rows={4} value={selected.note} onChange={(event) => updateNode(selected.id, { note: event.target.value })} /></Field>
            </>}

            <div className="edge-settings">
              <div className="edge-settings-heading"><div><strong>Исходящие связи</strong><span>{selected.type === 'question' ? 'Подписи становятся кнопками' : selected.type === 'condition' ? 'Обязательны ветки «Да» и «Нет»' : 'Переход после выполнения'}</span></div><IconButton label="Добавить связь" onClick={addEdge}><Plus size={15} /></IconButton></div>
              {draft.graph.edges.filter((edge) => edge.from === selected.id).map((edge) => <div className="edge-editor" key={edge.id}>
                <div className="edge-editor-top"><code>{edge.id}</code><IconButton label="Удалить связь" onClick={() => updateDraft((current) => ({ ...current, graph: { ...current.graph, edges: current.graph.edges.filter((item) => item.id !== edge.id) } }))}><Trash2 size={13} /></IconButton></div>
                <select aria-label={`Следующий блок для ${edge.id}`} value={edge.to} onChange={(event) => updateEdge(edge.id, { to: event.target.value })}>{draft.graph.nodes.filter((node) => node.id !== selected.id).map((node) => <option key={node.id} value={node.id}>{node.title}</option>)}</select>
                {selected.type === 'question' && <input aria-label={`Подпись кнопки ${edge.id}`} placeholder="Без кнопки — свободный ответ" value={edge.label ?? ''} onChange={(event) => updateEdge(edge.id, { label: event.target.value || undefined })} />}
                {selected.type === 'condition' && <select aria-label={`Ветка условия ${edge.id}`} value={edge.branch ?? ''} onChange={(event) => updateEdge(edge.id, { branch: event.target.value as 'true' | 'false' })}><option value="true">Да — условие истинно</option><option value="false">Нет — условие ложно</option></select>}
              </div>)}
              {!draft.graph.edges.some((edge) => edge.from === selected.id) && <p className="edge-empty">Связей нет. Добавьте переход, если сценарий должен продолжаться.</p>}
            </div>
            {selected.type !== 'trigger' && <button type="button" className="button button-danger-ghost full-width" onClick={removeSelected}><Trash2 size={16} />Удалить блок</button>}
          </div> : <div className="empty-state"><MousePointer2 size={26} /><strong>Выберите блок</strong><p>Его настройки и связи появятся здесь.</p></div>)}

          {rightTab === 'versions' && <div className="version-history">
            <div className="version-history-note"><History size={16} /><p>Откат меняет черновик и версию для новых диалогов. Активные сессии не переносятся.</p></div>
            {detail.data?.versions.length === 0 && <div className="empty-state"><History size={25} /><strong>Версий пока нет</strong><p>Сохраните и опубликуйте первый сценарий.</p></div>}
            {detail.data?.versions.map((version) => <div className={cx('version-row', version.version === selectedBot.publishedVersion && 'is-current')} key={version.id}>
              <div><strong>Версия {version.version}</strong><span>{new Date(version.createdAt).toLocaleString('ru-RU')} · ревизия {version.graphRevision}</span></div>
              {version.version === selectedBot.publishedVersion ? <span className="version-current">Активна</span> : <button type="button" disabled={dirty} title={dirty ? 'Сохраните черновик' : 'Восстановить версию'} onClick={() => setRollbackVersion(version.version)}>Откатить</button>}
            </div>)}
          </div>}

          {rightTab === 'log' && <div className="execution-log">
            {detail.data?.logs.length === 0 && <div className="empty-state"><ListChecks size={25} /><strong>Запусков пока нет</strong><p>Запустите эмулятор или отправьте сообщение в опубликованного бота.</p></div>}
            {detail.data?.logs.map((log) => <div className="execution-entry" key={log.id}>
              <button type="button" className="log-summary" onClick={() => setExpandedLog(expandedLog === log.id ? null : log.id)}>
                {expandedLog === log.id ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <div><strong>{log.source === 'emulator' ? 'Эмулятор' : 'Канал'} · {log.sessionKey}</strong><span>{new Date(log.createdAt).toLocaleString('ru-RU')} · {log.input.slice(0, 100)}</span></div>
                <span className={cx('log-success', log.status === 'error' && 'is-error')}>{log.status === 'waiting' ? 'Ожидает' : log.status === 'handoff' ? 'Оператор' : log.status === 'completed' ? 'Завершён' : log.status}</span>
              </button>
              {expandedLog === log.id && <div className="execution-steps">{log.steps.map((step, index) => <div className="log-row" key={`${log.id}-${index}`}><time>{String(index + 1).padStart(2, '0')}</time><span className="log-line" /><div><strong>{step.title}</strong><span>{step.detail}</span></div></div>)}</div>}
            </div>)}
          </div>}
        </aside>
      </div>

      <Modal open={publishOpen} onOpenChange={setPublishOpen} title={`Опубликовать версию ${(selectedBot.publishedVersion ?? 0) + 1}?`} description="Новые диалоги начнут использовать эту версию. Активные диалоги останутся на предыдущей версии сценария.">
        <div className="publish-summary"><div><CheckCircle2 size={18} /><span>Проверка схемы</span><strong>Ошибок нет</strong></div><div><MessageSquareText size={18} /><span>Канал</span><strong>{selectedBot.provider}</strong></div><div><GitBranch size={18} /><span>Состав</span><strong>{draft.graph.nodes.length} блоков · {draft.graph.edges.length} связей</strong></div></div>
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => setPublishOpen(false)}>Отмена</button><button type="button" className="button button-primary" disabled={publish.isPending} onClick={() => publish.mutate({ botId: draft.botId, expectedRevision: draft.revision })}><Rocket size={16} />{publish.isPending ? 'Публикуем…' : 'Опубликовать'}</button></div>
      </Modal>

      <Modal open={rollbackVersion !== null} onOpenChange={(open) => { if (!open) setRollbackVersion(null); }} title={`Откатить до версии ${rollbackVersion}?`} description="Граф этой версии станет текущим черновиком и будет назначен новым диалогам. Активные сессии сохранят закреплённые версии.">
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => setRollbackVersion(null)}>Отмена</button><button type="button" className="button button-primary" disabled={rollback.isPending} onClick={() => rollbackVersion !== null && rollback.mutate({ botId: draft.botId, expectedRevision: draft.revision, version: rollbackVersion })}>Подтвердить откат</button></div>
      </Modal>

      <BotEmulator key={draft.botId} open={emulatorOpen} onOpenChange={setEmulatorOpen} botId={draft.botId} provider={selectedBot.provider} onRun={() => { void detail.refetch(); }} />
    </div>
  );
}

function BotEmulator({ open, onOpenChange, botId, provider, onRun }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  botId: number;
  provider: 'Telegram' | 'MAX';
  onRun: () => void;
}) {
  const [session, setSession] = useState<EmulatorSession | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const chatRef = useRef<HTMLDivElement>(null);
  const apply = (value: EmulatorSession) => {
    setSession(value);
    setError(null);
    setText('');
    onRun();
  };
  const start = trpc.bots.emulatorStart.useMutation({ onSuccess: apply, onError: (reason) => setError(errorText(reason)) });
  const advance = trpc.bots.emulatorInput.useMutation({ onSuccess: apply, onError: (reason) => setError(errorText(reason)) });
  const { mutate: startEmulator } = start;

  useEffect(() => {
    if (open && !started.current) {
      started.current = true;
      startEmulator({ botId });
    }
  }, [open, botId, startEmulator]);

  useEffect(() => {
    chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight });
  }, [session?.messages.length]);

  const send = (input: Exclude<BotRuntimeInput, { type: 'start' }>) => {
    if (!session || advance.isPending) return;
    advance.mutate({ sessionId: session.id, expectedRevision: session.revision, input });
  };
  const lastMessage = session?.messages.at(-1);
  const options = lastMessage?.kind === 'bot' ? lastMessage.buttons : [];
  const restart = () => {
    setSession(null);
    setError(null);
    start.mutate({ botId });
  };
  const handleOpenChange = (next: boolean) => {
    if (!next) {
      started.current = false;
      setSession(null);
      setError(null);
      setText('');
    }
    onOpenChange(next);
  };

  return <Modal open={open} onOpenChange={handleOpenChange} title="Эмулятор диалога" description="Серверный черновик выполняется тем же runtime, что и канальный бот. Реальные заявки и сообщения не изменяются." className="emulator-dialog">
    <div className="emulator-channel-row"><span>Тестовый канал</span><span><ChannelIcon channel={provider} label /></span></div>
    <div className="emulator-chat" ref={chatRef}>
      {start.isPending && <div className="emulator-loading"><LoaderCircle className="spin" size={18} />Запускаем серверный сценарий…</div>}
      {session?.messages.map((message) => <div key={message.id} className={cx('emulator-message', message.kind === 'user' && 'is-user', message.kind === 'system' && 'is-system')}>
        {message.kind === 'bot' ? <span className="avatar avatar-sm avatar-bot"><Bot size={14} /></span> : message.kind === 'user' ? <span className="avatar avatar-sm"><UserRound size={14} /></span> : null}
        <p>{message.text}</p>
      </div>)}
    </div>
    {error && <div className="emulator-error" role="alert">{error}</div>}
    {options.length > 0 && session?.status === 'waiting' && <div className="emulator-options">{options.map((option) => <button type="button" key={option.id} disabled={advance.isPending} onClick={() => send({ type: 'button', edgeId: option.id, label: option.label })}>{option.label}</button>)}</div>}
    {session && !['handoff', 'completed'].includes(session.status) && <>
      <div className="emulator-input"><input autoFocus value={text} disabled={advance.isPending} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && text.trim()) send({ type: 'text', text: text.trim() }); }} placeholder="Сообщение клиента или /operator" aria-label="Сообщение эмулятора" /><button type="button" className="button button-primary" disabled={!text.trim() || advance.isPending} onClick={() => { const value = text.trim(); send(value.startsWith('/') ? { type: 'command', text: value } : { type: 'text', text: value }); }}>{advance.isPending ? <LoaderCircle className="spin" size={16} /> : <Send size={16} />}Отправить</button></div>
      <button type="button" className="emulator-command" disabled={advance.isPending} onClick={() => send({ type: 'command', text: '/operator' })}><Headphones size={14} />Проверить команду /operator</button>
    </>}
    {session && ['handoff', 'completed'].includes(session.status) && <div className="emulator-complete"><CheckCircle2 size={18} /><span>{session.status === 'handoff' ? 'Диалог передан оператору' : 'Сценарий завершён'} · журнал сохранён</span><button type="button" onClick={restart}><Play size={14} />Повторить</button></div>}
    {session && <div className="emulator-variables"><span>Переменные</span>{Object.entries(session.variables).filter(([key]) => !['contact', 'channel', 'ticketId', 'input'].includes(key)).map(([key, value]) => <code key={key}>{key} = {value}</code>)}{Object.keys(session.variables).every((key) => ['contact', 'channel', 'ticketId', 'input'].includes(key)) && <small>Пользовательские переменные появятся после ответов</small>}</div>}
  </Modal>;
}
