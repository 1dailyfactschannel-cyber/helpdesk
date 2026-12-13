export const REPORT_METRICS = [
  { key: 'tickets', label: 'Поступило заявок', format: 'int' },
  { key: 'resolved', label: 'Решено', format: 'int' },
  { key: 'openTickets', label: 'Активные', format: 'int' },
  { key: 'resolutionRate', label: 'Доля решённых', format: 'percent' },
  { key: 'avgFirstResponseMin', label: 'Первый ответ', format: 'duration' },
  { key: 'avgResolutionMin', label: 'Время решения', format: 'duration' },
  { key: 'slaFirstResponse', label: 'SLA первого ответа', format: 'percent' },
  { key: 'slaResolution', label: 'SLA решения', format: 'percent' },
  { key: 'messages', label: 'Сообщений', format: 'int' },
  { key: 'unread', label: 'Непрочитанные', format: 'int' },
] as const;

export type ReportMetricKey = (typeof REPORT_METRICS)[number]['key'];
export type ReportMetricFormat = (typeof REPORT_METRICS)[number]['format'];

export const REPORT_METRIC_KEYS = REPORT_METRICS.map((metric) => metric.key) as ReportMetricKey[];

export const REPORT_DIMENSIONS = [
  { key: 'day', label: 'День создания', kind: 'date', multi: false },
  { key: 'week', label: 'Неделя', kind: 'date', multi: false },
  { key: 'month', label: 'Месяц', kind: 'date', multi: false },
  { key: 'channel', label: 'Канал', kind: 'enum', multi: false },
  { key: 'status', label: 'Статус', kind: 'enum', multi: false },
  { key: 'priority', label: 'Приоритет', kind: 'enum', multi: false },
  { key: 'workMode', label: 'Режим работы', kind: 'enum', multi: false },
  { key: 'archived', label: 'Архивность', kind: 'enum', multi: false },
  { key: 'department', label: 'Департамент', kind: 'org', multi: false },
  { key: 'team', label: 'Отдел', kind: 'org', multi: false },
  { key: 'agent', label: 'Исполнитель', kind: 'org', multi: false },
  { key: 'clientGroup', label: 'Группа клиента', kind: 'org', multi: false },
  { key: 'label', label: 'Метка', kind: 'org', multi: true },
  { key: 'tag', label: 'Тег', kind: 'org', multi: true },
] as const;

export type ReportDimensionKey = (typeof REPORT_DIMENSIONS)[number]['key'];

export const REPORT_DIMENSION_KEYS = REPORT_DIMENSIONS.map((dimension) => dimension.key) as ReportDimensionKey[];

/** Измерения, по которым можно фильтровать отчёт (период задаётся отдельно). */
export const REPORT_FILTER_DIMENSIONS = REPORT_DIMENSIONS
  .filter((dimension) => dimension.kind !== 'date')
  .map((dimension) => dimension.key) as ReportDimensionKey[];

export interface ReportPeriod {
  /** Дата начала включительно, YYYY-MM-DD (UTC). */
  from: string;
  /** Дата конца включительно, YYYY-MM-DD (UTC). */
  to: string;
}

export interface ReportFilter {
  dimension: ReportDimensionKey;
  values: string[];
}

export interface ReportSpec {
  period: ReportPeriod;
  metrics: ReportMetricKey[];
  groupBy: ReportDimensionKey | null;
  filters: ReportFilter[];
}

export type ReportMetricValue = number | null;

export interface ReportRow {
  key: string;
  label: string;
  values: Partial<Record<ReportMetricKey, ReportMetricValue>>;
}

export interface ReportResult {
  generatedAt: string;
  period: ReportPeriod;
  metrics: ReportMetricKey[];
  groupBy: ReportDimensionKey | null;
  rows: ReportRow[];
  totals: Partial<Record<ReportMetricKey, ReportMetricValue>>;
  /** Заявок в периоде после фильтров, до развёртки multi-измерений. */
  factCount: number;
}

export interface ReportFilterOptions {
  channels: string[];
  statuses: string[];
  priorities: string[];
  workModes: string[];
  archivedStates: string[];
  departments: string[];
  teams: string[];
  agents: string[];
  clientGroups: string[];
  labels: string[];
  tags: string[];
}
