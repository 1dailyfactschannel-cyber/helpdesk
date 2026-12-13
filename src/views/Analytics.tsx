import { useMemo, useState } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import {
  BarChart3,
  CalendarDays,
  Download,
  Filter,
  LoaderCircle,
  Plus,
  SlidersHorizontal,
  Table2,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { trpc } from '../providers/trpc';
import {
  REPORT_DIMENSIONS,
  REPORT_FILTER_DIMENSIONS,
  REPORT_METRICS,
  type ReportDimensionKey,
  type ReportFilter,
  type ReportFilterOptions,
  type ReportMetricFormat,
  type ReportMetricKey,
  type ReportMetricValue,
  type ReportResult,
} from '../types';
import { IconButton } from '../components/Common';
import { cx, downloadFile } from '../lib/utils';

const CHART_COLORS = ['#0064e6', '#2f7f79', '#7c3aed', '#d97706', '#dc2626', '#0891b2', '#65a30d', '#db2777', '#4f46e5', '#0f766e'];

const DIMENSION_LABELS = Object.fromEntries(REPORT_DIMENSIONS.map((dimension) => [dimension.key, dimension.label])) as Record<ReportDimensionKey, string>;
const METRIC_LABELS = Object.fromEntries(REPORT_METRICS.map((metric) => [metric.key, metric.label])) as Record<ReportMetricKey, string>;
const METRIC_FORMATS = Object.fromEntries(REPORT_METRICS.map((metric) => [metric.key, metric.format])) as Record<ReportMetricKey, ReportMetricFormat>;

const FILTER_OPTION_KEYS: Record<ReportDimensionKey, keyof ReportFilterOptions | null> = {
  day: null, week: null, month: null,
  channel: 'channels', status: 'statuses', priority: 'priorities', workMode: 'workModes',
  archived: 'archivedStates',
  department: 'departments', team: 'teams', agent: 'agents',
  clientGroup: 'clientGroups', label: 'labels', tag: 'tags',
};

const WORK_MODE_LABELS: Record<string, string> = { ticket: 'Длинные заявки', chat: 'Быстрые чаты' };
const ARCHIVED_LABELS: Record<string, string> = { active: 'Активные', archived: 'Архивные' };

function filterValueLabel(dimension: ReportDimensionKey, value: string): string {
  if (dimension === 'workMode') return WORK_MODE_LABELS[value] ?? value;
  if (dimension === 'archived') return ARCHIVED_LABELS[value] ?? value;
  return value;
}

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

function presetPeriod(days: number) {
  const now = new Date();
  return { from: isoDate(new Date(now.getTime() - (days - 1) * 86_400_000)), to: isoDate(now) };
}

function formatMetric(value: ReportMetricValue | undefined, format: ReportMetricFormat): string {
  if (value === null || value === undefined) return '—';
  if (format === 'percent') return `${value.toFixed(1).replace('.', ',')}%`;
  if (format === 'duration') {
    const minutes = Math.round(value);
    if (minutes < 60) return `${minutes} мин`;
    const hours = Math.floor(minutes / 60);
    return `${hours} ч ${String(minutes % 60).padStart(2, '0')} мин`;
  }
  return Math.round(value).toLocaleString('ru-RU');
}

function formatPeriodLabel(period: { from: string; to: string }): string {
  const format = (iso: string) => new Date(`${iso}T00:00:00Z`)
    .toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  return `${format(period.from)} — ${format(period.to)}`;
}

type ChartKind = 'bar' | 'line' | 'pie' | 'table';

export function Analytics({ showToast }: { showToast: (title: string, description?: string) => void }) {
  const [preset, setPreset] = useState<7 | 30 | 90 | 'custom'>(30);
  const [custom, setCustom] = useState(() => presetPeriod(30));
  const period = preset === 'custom' ? custom : presetPeriod(preset);
  const periodValid = period.from <= period.to;

  const overviewQuery = trpc.reports.run.useQuery({
    period,
    metrics: ['tickets', 'resolved', 'avgFirstResponseMin', 'avgResolutionMin', 'slaFirstResponse', 'slaResolution'],
    groupBy: 'day',
    filters: [],
  }, { enabled: periodValid, placeholderData: keepPreviousData, refetchOnWindowFocus: false });

  return (
    <div className="analytics-view view-container">
      <header className="view-header">
        <div>
          <div className="view-kicker"><BarChart3 size={16} /> Контроль качества</div>
          <h1>Аналитика и отчёты</h1>
          <p>Реальные данные заявок: показатели, группировки и фильтры настраиваются под задачу</p>
        </div>
        <div className="view-actions">
          <div className="period-switch" aria-label="Период отчёта">
            {([7, 30, 90] as const).map((value) => <button type="button" key={value} className={preset === value ? 'is-active' : ''} onClick={() => setPreset(value)}>{value} дней</button>)}
            <button type="button" className={preset === 'custom' ? 'is-active' : ''} onClick={() => setPreset('custom')}><CalendarDays size={14} />Период</button>
          </div>
        </div>
      </header>

      {preset === 'custom' && (
        <div className="report-custom-period">
          <label>с <input type="date" value={custom.from} max={custom.to} onChange={(event) => setCustom((current) => ({ ...current, from: event.target.value }))} /></label>
          <label>по <input type="date" value={custom.to} min={custom.from} max={isoDate(new Date())} onChange={(event) => setCustom((current) => ({ ...current, to: event.target.value }))} /></label>
          <span>{formatPeriodLabel(period)}</span>
        </div>
      )}

      <Overview query={overviewQuery} period={period} />
      <ReportBuilder period={period} periodValid={periodValid} showToast={showToast} />
    </div>
  );
}

type ReportQuery = {
  data?: ReportResult;
  isLoading: boolean;
  isError: boolean;
  error: { message: string } | null;
  refetch: () => void;
};

function Overview({ query, period }: { query: ReportQuery; period: { from: string; to: string } }) {
  const chartData = useMemo(() => (query.data?.rows ?? []).map((row) => ({
    label: row.label,
    tickets: Number(row.values.tickets ?? 0),
    resolved: Number(row.values.resolved ?? 0),
  })), [query.data]);

  if (query.isLoading) return <div className="workspace-feedback" role="status"><LoaderCircle className="spin" size={25} /><strong>Считаем показатели</strong><p>Агрегируем заявки за выбранный период.</p></div>;
  if (query.isError) return <div className="workspace-feedback is-error" role="alert"><BarChart3 size={26} /><strong>Не удалось построить обзор</strong><p>{query.error?.message}</p><button type="button" className="button button-secondary" onClick={() => query.refetch()}>Повторить</button></div>;
  if (!query.data) return null;

  const totals = query.data.totals;
  const cards: { key: ReportMetricKey; hint: string }[] = [
    { key: 'tickets', hint: `${query.data.factCount} за период` },
    { key: 'resolved', hint: 'закрыты с решением' },
    { key: 'avgFirstResponseMin', hint: 'среднее по отвеченным' },
    { key: 'slaFirstResponse', hint: 'с учётом просроченных' },
  ];

  return (
    <>
      <div className="metrics-grid">
        {cards.map((card) => (
          <section className="metric-card" key={card.key}>
            <div className="metric-label"><BarChart3 size={16} /><span>{METRIC_LABELS[card.key]}</span></div>
            <div className="metric-value">{formatMetric(totals[card.key], METRIC_FORMATS[card.key])}</div>
            <div className="metric-foot"><span>{card.hint}</span></div>
          </section>
        ))}
      </div>

      <section className="chart-panel volume-chart-panel">
        <div className="chart-heading">
          <div><h2>Динамика обращений</h2><p>{formatPeriodLabel(period)} · по дням создания</p></div>
          <div className="chart-legend"><span><i className="legend-incoming" />Поступило</span><span><i className="legend-resolved" />Решено</span></div>
        </div>
        {chartData.length === 0 ? (
          <div className="empty-state"><BarChart3 size={26} /><strong>Нет данных за период</strong><p>Заявки, созданные в выбранные даты, появятся на графике.</p></div>
        ) : (
          <div className="chart-wrap" aria-label="График поступивших и решённых заявок">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 16, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#e7edf3" strokeDasharray="3 5" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: '#667587', fontSize: 12 }} dy={8} />
                <YAxis tickLine={false} axisLine={false} tick={{ fill: '#667587', fontSize: 12 }} allowDecimals={false} />
                <Tooltip contentStyle={{ border: '1px solid #dce5ed', borderRadius: 10, boxShadow: '0 12px 30px rgba(30,48,66,.10)', fontFamily: 'Onest Variable' }} labelStyle={{ color: '#182535', fontWeight: 600 }} />
                <Area type="monotone" dataKey="tickets" name="Поступило" stroke="#0064e6" strokeWidth={2.2} fill="#0064e6" fillOpacity={0.09} activeDot={{ r: 5, strokeWidth: 3, stroke: '#ffffff' }} />
                <Area type="monotone" dataKey="resolved" name="Решено" stroke="#2f7f79" strokeWidth={2} fill="#2f7f79" fillOpacity={0.05} activeDot={{ r: 4, strokeWidth: 2, stroke: '#ffffff' }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
    </>
  );
}

function ReportBuilder({ period, periodValid, showToast }: { period: { from: string; to: string }; periodValid: boolean; showToast: (title: string, description?: string) => void }) {
  const [metrics, setMetrics] = useState<ReportMetricKey[]>(['tickets', 'resolved']);
  const [groupBy, setGroupBy] = useState<ReportDimensionKey | null>('channel');
  const [filters, setFilters] = useState<ReportFilter[]>([]);
  const [chartKind, setChartKind] = useState<ChartKind>('bar');

  const optionsQuery = trpc.reports.filterOptions.useQuery(undefined, { refetchOnWindowFocus: false });
  // Фильтр без выбранных значений не ограничивает выборку — не отправляем его на сервер.
  const activeFilters = filters.filter((filter) => filter.values.length > 0);
  const reportQuery = trpc.reports.run.useQuery(
    { period, metrics, groupBy, filters: activeFilters },
    { enabled: periodValid && metrics.length > 0, placeholderData: keepPreviousData, refetchOnWindowFocus: false },
  );

  const toggleMetric = (key: ReportMetricKey) => {
    setMetrics((current) => {
      if (current.includes(key)) return current.length > 1 ? current.filter((item) => item !== key) : current;
      return [...current, key];
    });
  };

  const addFilter = (dimension: ReportDimensionKey) => {
    setFilters((current) => [...current, { dimension, values: [] }]);
  };

  const toggleFilterValue = (index: number, value: string) => {
    setFilters((current) => current.map((filter, i) => {
      if (i !== index) return filter;
      const values = filter.values.includes(value)
        ? filter.values.filter((item) => item !== value)
        : [...filter.values, value];
      return { ...filter, values };
    }));
  };

  const exportCsv = () => {
    const result = reportQuery.data;
    if (!result) return;
    const dimensionLabel = result.groupBy ? DIMENSION_LABELS[result.groupBy] : 'Показатель';
    const header = [dimensionLabel, ...result.metrics.map((metric) => METRIC_LABELS[metric])];
    const formatCsv = (metric: ReportMetricKey, value: ReportMetricValue | undefined) => {
      if (value === null || value === undefined) return '';
      const format = METRIC_FORMATS[metric];
      return format === 'int' ? String(Math.round(value)) : value.toFixed(2).replace('.', ',');
    };
    const lines = result.rows.map((row) => [row.label, ...result.metrics.map((metric) => formatCsv(metric, row.values[metric]))].join(';'));
    const totalRow = ['Итого', ...result.metrics.map((metric) => formatCsv(metric, result.totals[metric]))].join(';');
    downloadFile(`helpdesk-report-${period.from}_${period.to}.csv`, `\uFEFF${[header.join(';'), ...lines, totalRow].join('\n')}`, 'text/csv;charset=utf-8');
    showToast('Отчёт выгружен', `CSV · ${result.rows.length} строк · ${formatPeriodLabel(period)}`);
  };

  const availableFilterDimensions = REPORT_FILTER_DIMENSIONS.filter((dimension) => !filters.some((filter) => filter.dimension === dimension));

  return (
    <section className="report-builder">
      <div className="chart-heading">
        <div><h2>Конструктор отчёта</h2><p>Любые показатели, группировка и фильтры по полям заявок</p></div>
        <SlidersHorizontal size={19} />
      </div>

      <div className="report-controls">
        <div className="report-control-block">
          <span className="report-control-label">Показатели</span>
          <div className="report-chip-cloud" role="group" aria-label="Показатели отчёта">
            {REPORT_METRICS.map((metric) => (
              <button key={metric.key} type="button" aria-pressed={metrics.includes(metric.key)}
                className={cx('report-chip', metrics.includes(metric.key) && 'is-active')}
                onClick={() => toggleMetric(metric.key)}>{metric.label}</button>
            ))}
          </div>
        </div>
        <div className="report-control-row">
          <label className="report-control-inline">
            <span className="report-control-label">Группировка</span>
            <select value={groupBy ?? ''} onChange={(event) => setGroupBy((event.target.value || null) as ReportDimensionKey | null)} aria-label="Группировка отчёта">
              <option value="">Без группировки</option>
              {REPORT_DIMENSIONS.map((dimension) => <option key={dimension.key} value={dimension.key}>{dimension.label}</option>)}
            </select>
          </label>
          <div className="report-control-inline">
            <span className="report-control-label">Вид</span>
            <div className="period-switch compact" role="group" aria-label="Вид отчёта">
              {([['bar', 'Столбцы'], ['line', 'Линии'], ['pie', 'Доли'], ['table', 'Таблица']] as const).map(([kind, label]) => (
                <button key={kind} type="button" className={chartKind === kind ? 'is-active' : ''} onClick={() => setChartKind(kind)}>{label}</button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="report-filters">
        <div className="report-filter-heading">
          <span className="report-control-label"><Filter size={14} />Фильтры</span>
          {availableFilterDimensions.length > 0 && (
            <label className="report-add-filter">
              <Plus size={14} />
              <select value="" onChange={(event) => { if (event.target.value) addFilter(event.target.value as ReportDimensionKey); }} aria-label="Добавить фильтр">
                <option value="">Добавить фильтр</option>
                {availableFilterDimensions.map((dimension) => <option key={dimension} value={dimension}>{DIMENSION_LABELS[dimension]}</option>)}
              </select>
            </label>
          )}
        </div>
        {filters.length === 0 && <p className="report-filters-empty">Фильтры не заданы — в отчёт попадают все заявки периода.</p>}
        {filters.map((filter, index) => {
          const optionKey = FILTER_OPTION_KEYS[filter.dimension];
          const options = optionKey && optionsQuery.data ? optionsQuery.data[optionKey] : [];
          return (
            <div className="report-filter-row" key={filter.dimension}>
              <strong>{DIMENSION_LABELS[filter.dimension]}</strong>
              <div className="report-chip-cloud">
                {optionsQuery.isLoading && <span className="report-filter-hint">Загружаем значения…</span>}
                {options.map((option) => (
                  <button key={option} type="button" aria-pressed={filter.values.includes(option)}
                    className={cx('report-chip small', filter.values.includes(option) && 'is-active')}
                    onClick={() => toggleFilterValue(index, option)}>
                    {filterValueLabel(filter.dimension, option)}
                  </button>
                ))}
                {!optionsQuery.isLoading && options.length === 0 && <span className="report-filter-hint">Нет значений в данных</span>}
              </div>
              {filter.values.length > 0 && <span className="report-filter-count">{filter.values.length}</span>}
              <IconButton label={`Убрать фильтр ${DIMENSION_LABELS[filter.dimension]}`} onClick={() => setFilters((current) => current.filter((_, i) => i !== index))}><X size={14} /></IconButton>
            </div>
          );
        })}
      </div>

      <ReportResultView query={reportQuery} chartKind={chartKind} groupBy={groupBy} onExport={exportCsv} />
    </section>
  );
}

function ReportResultView({ query, chartKind, groupBy, onExport }: {
  query: ReportQuery;
  chartKind: ChartKind;
  groupBy: ReportDimensionKey | null;
  onExport: () => void;
}) {
  const result = query.data;
  const chartData = useMemo(() => {
    if (!result) return [];
    return result.rows.map((row) => ({
      name: row.label,
      ...Object.fromEntries(result.metrics.map((metric) => [metric, Number(row.values[metric] ?? 0)])),
    }));
  }, [result]);

  if (query.isLoading) return <div className="workspace-feedback" role="status"><LoaderCircle className="spin" size={25} /><strong>Формируем отчёт</strong><p>Считаем показатели по выбранным полям.</p></div>;
  if (query.isError) return <div className="workspace-feedback is-error" role="alert"><Table2 size={26} /><strong>Не удалось построить отчёт</strong><p>{query.error?.message}</p><button type="button" className="button button-secondary" onClick={() => query.refetch()}>Повторить</button></div>;
  if (!result) return null;

  return (
    <div className="report-result">
      <div className="report-result-heading">
        <span>{result.factCount.toLocaleString('ru-RU')} заявок в выборке{groupBy ? ` · ${result.rows.length} групп` : ''}</span>
        <button type="button" className="button button-secondary" disabled={result.rows.length === 0} onClick={onExport}><Download size={16} />Выгрузить CSV</button>
      </div>

      {result.factCount === 0 ? (
        <div className="empty-state"><Table2 size={26} /><strong>По фильтрам ничего не найдено</strong><p>Измените период или ослабьте фильтры, чтобы увидеть данные.</p></div>
      ) : (
        <>
          {groupBy && chartKind !== 'table' && result.rows.length > 0 && (
            <div className="chart-wrap report-chart" aria-label="Диаграмма отчёта">
              <ResponsiveContainer width="100%" height="100%">
                {chartKind === 'bar' ? (
                  <BarChart data={chartData} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}>
                    <CartesianGrid horizontal={false} stroke="#e7edf3" strokeDasharray="3 5" />
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={130} tick={{ fill: '#3c4c5d', fontSize: 12 }} />
                    <Tooltip cursor={{ fill: '#f3f7fa' }} contentStyle={{ border: '1px solid #dce5ed', borderRadius: 10, fontFamily: 'Onest Variable' }} />
                    {result.metrics.map((metric, index) => (
                      <Bar key={metric} dataKey={metric} name={METRIC_LABELS[metric]} fill={CHART_COLORS[index % CHART_COLORS.length]} radius={[0, 4, 4, 0]} barSize={10} />
                    ))}
                  </BarChart>
                ) : chartKind === 'line' ? (
                  <AreaChart data={chartData} margin={{ top: 16, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="#e7edf3" strokeDasharray="3 5" />
                    <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fill: '#667587', fontSize: 12 }} dy={8} />
                    <YAxis tickLine={false} axisLine={false} tick={{ fill: '#667587', fontSize: 12 }} />
                    <Tooltip contentStyle={{ border: '1px solid #dce5ed', borderRadius: 10, fontFamily: 'Onest Variable' }} />
                    {result.metrics.map((metric, index) => (
                      <Area key={metric} type="monotone" dataKey={metric} name={METRIC_LABELS[metric]} stroke={CHART_COLORS[index % CHART_COLORS.length]} strokeWidth={2} fill={CHART_COLORS[index % CHART_COLORS.length]} fillOpacity={0.07} />
                    ))}
                  </AreaChart>
                ) : (
                  <PieChart>
                    <Pie data={chartData} dataKey={result.metrics[0]} nameKey="name" innerRadius="52%" outerRadius="82%" paddingAngle={2} strokeWidth={2} stroke="#ffffff">
                      {chartData.map((entry, index) => <Cell key={entry.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />)}
                    </Pie>
                    <Tooltip contentStyle={{ border: '1px solid #dce5ed', borderRadius: 10, fontFamily: 'Onest Variable' }} />
                  </PieChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
          {chartKind === 'pie' && groupBy && (
            <div className="report-pie-legend">
              {chartData.map((entry, index) => (
                <span key={entry.name}><i style={{ background: CHART_COLORS[index % CHART_COLORS.length] }} />{entry.name}</span>
              ))}
            </div>
          )}

          {groupBy ? (
            <div className="report-table-wrap">
              <table className="report-table">
                <thead>
                  <tr><th>{DIMENSION_LABELS[groupBy]}</th>{result.metrics.map((metric) => <th key={metric}>{METRIC_LABELS[metric]}</th>)}</tr>
                </thead>
                <tbody>
                  {result.rows.map((row) => (
                    <tr key={row.key}>
                      <td>{row.label}</td>
                      {result.metrics.map((metric) => <td key={metric}>{formatMetric(row.values[metric], METRIC_FORMATS[metric])}</td>)}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Итого</td>
                    {result.metrics.map((metric) => <td key={metric}>{formatMetric(result.totals[metric], METRIC_FORMATS[metric])}</td>)}
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <div className="report-table-wrap">
              <table className="report-table">
                <thead><tr><th>Показатель</th><th>Значение</th></tr></thead>
                <tbody>
                  {result.metrics.map((metric) => (
                    <tr key={metric}><td>{METRIC_LABELS[metric]}</td><td>{formatMetric(result.totals[metric], METRIC_FORMATS[metric])}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
