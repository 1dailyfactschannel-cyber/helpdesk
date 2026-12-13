import type {
  ReportDimensionKey,
  ReportFilter,
  ReportMetricKey,
  ReportMetricValue,
  ReportResult,
  ReportRow,
  ReportSpec,
} from "@contracts/reports";

/** Плоская запись заявки для агрегации. Собирается в queries без доменной логики. */
export interface ReportFact {
  id: number;
  createdAt: Date;
  channel: string;
  status: string;
  priority: string;
  workMode: string;
  unread: number;
  firstResponseAt: Date | null;
  firstResponseDueAt: Date;
  resolutionDueAt: Date;
  resolvedAt: Date | null;
  archived: boolean;
  department: string | null;
  team: string | null;
  agent: string | null;
  clientGroup: string | null;
  labels: string[];
  tags: string[];
  messages: number;
}

const NO_VALUE = "__none__";

const NO_VALUE_LABELS: Partial<Record<ReportDimensionKey, string>> = {
  department: "Без департамента",
  team: "Без отдела",
  agent: "Не назначен",
  clientGroup: "Без группы",
  label: "Без метки",
  tag: "Без тегов",
};

const RU_MONTHS = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];

const RU_MONTHS_NOM = [
  "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
  "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
];

const WORK_MODE_LABELS: Record<string, string> = {
  ticket: "Длинные заявки",
  chat: "Быстрые чаты",
};

const ARCHIVED_LABELS: Record<string, string> = {
  active: "Активные",
  archived: "Архивные",
};

function utcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function utcMonthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/** Понедельник ISO-недели как ключ сортировки. */
export function utcWeekKey(date: Date): string {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const weekday = day.getUTCDay() || 7;
  day.setUTCDate(day.getUTCDate() - weekday + 1);
  return day.toISOString().slice(0, 10);
}

function formatDayLabel(key: string): string {
  const date = new Date(`${key}T00:00:00Z`);
  return `${date.getUTCDate()} ${RU_MONTHS[date.getUTCMonth()]}`;
}

function formatWeekLabel(key: string): string {
  const monday = new Date(`${key}T00:00:00Z`);
  const sunday = new Date(monday);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  return `${monday.getUTCDate()} ${RU_MONTHS[monday.getUTCMonth()]} — ${sunday.getUTCDate()} ${RU_MONTHS[sunday.getUTCMonth()]}`;
}

function formatMonthLabel(key: string): string {
  const [year, month] = key.split("-").map(Number);
  return `${RU_MONTHS_NOM[(month ?? 1) - 1]} ${year}`;
}

function dimensionKeys(fact: ReportFact, dimension: ReportDimensionKey): string[] {
  switch (dimension) {
    case "day": return [utcDayKey(fact.createdAt)];
    case "week": return [utcWeekKey(fact.createdAt)];
    case "month": return [utcMonthKey(fact.createdAt)];
    case "channel": return [fact.channel];
    case "status": return [fact.status];
    case "priority": return [fact.priority];
    case "workMode": return [fact.workMode];
    case "archived": return [fact.archived ? "archived" : "active"];
    case "department": return [fact.department ?? NO_VALUE];
    case "team": return [fact.team ?? NO_VALUE];
    case "agent": return [fact.agent ?? NO_VALUE];
    case "clientGroup": return [fact.clientGroup ?? NO_VALUE];
    case "label": return fact.labels.length > 0 ? fact.labels : [NO_VALUE];
    case "tag": return fact.tags.length > 0 ? fact.tags : [NO_VALUE];
  }
}

function dimensionLabel(dimension: ReportDimensionKey, key: string): string {
  if (key === NO_VALUE) return NO_VALUE_LABELS[dimension] ?? "—";
  switch (dimension) {
    case "day": return formatDayLabel(key);
    case "week": return formatWeekLabel(key);
    case "month": return formatMonthLabel(key);
    case "workMode": return WORK_MODE_LABELS[key] ?? key;
    case "archived": return ARCHIVED_LABELS[key] ?? key;
    default: return key;
  }
}

function matchesFilter(fact: ReportFact, filter: ReportFilter): boolean {
  if (filter.values.length === 0) return true;
  const keys = dimensionKeys(fact, filter.dimension);
  return keys.some((key) => filter.values.includes(key));
}

export function applyReportFilters(facts: ReportFact[], filters: ReportFilter[]): ReportFact[] {
  const active = filters.filter((filter) => filter.values.length > 0);
  if (active.length === 0) return facts;
  return facts.filter((fact) => active.every((filter) => matchesFilter(fact, filter)));
}

function minutesBetween(from: Date, to: Date): number {
  return (to.getTime() - from.getTime()) / 60_000;
}

/** Длительность в минутах или null для противоречивых данных (событие раньше создания). */
function durationMinutes(from: Date, to: Date): number | null {
  const minutes = minutesBetween(from, to);
  return minutes >= 0 ? minutes : null;
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function percent(met: number, total: number): number | null {
  if (total === 0) return null;
  return (met / total) * 100;
}

/** SLA первого ответа: просроченные без ответа считаются нарушением. */
function slaFirstResponse(facts: ReportFact[], now: Date): ReportMetricValue {
  const eligible = facts.filter((fact) => fact.firstResponseAt !== null || fact.firstResponseDueAt < now);
  const met = eligible.filter((fact) => fact.firstResponseAt !== null && fact.firstResponseAt <= fact.firstResponseDueAt);
  return percent(met.length, eligible.length);
}

function slaResolution(facts: ReportFact[], now: Date): ReportMetricValue {
  const eligible = facts.filter((fact) => fact.resolvedAt !== null || fact.resolutionDueAt < now);
  const met = eligible.filter((fact) => fact.resolvedAt !== null && fact.resolvedAt <= fact.resolutionDueAt);
  return percent(met.length, eligible.length);
}

export function computeMetric(facts: ReportFact[], metric: ReportMetricKey, now: Date): ReportMetricValue {
  switch (metric) {
    case "tickets": return facts.length;
    case "resolved": return facts.filter((fact) => fact.resolvedAt !== null).length;
    case "openTickets": return facts.filter((fact) => fact.resolvedAt === null).length;
    case "resolutionRate": return percent(
      facts.filter((fact) => fact.resolvedAt !== null).length,
      facts.length,
    );
    case "avgFirstResponseMin": return average(
      facts.filter((fact) => fact.firstResponseAt !== null)
        .map((fact) => durationMinutes(fact.createdAt, fact.firstResponseAt as Date))
        .filter((minutes): minutes is number => minutes !== null),
    );
    case "avgResolutionMin": return average(
      facts.filter((fact) => fact.resolvedAt !== null)
        .map((fact) => durationMinutes(fact.createdAt, fact.resolvedAt as Date))
        .filter((minutes): minutes is number => minutes !== null),
    );
    case "slaFirstResponse": return slaFirstResponse(facts, now);
    case "slaResolution": return slaResolution(facts, now);
    case "messages": return facts.reduce((sum, fact) => sum + fact.messages, 0);
    case "unread": return facts.reduce((sum, fact) => sum + fact.unread, 0);
  }
}

function isDateDimension(dimension: ReportDimensionKey | null): boolean {
  return dimension === "day" || dimension === "week" || dimension === "month";
}

export function runReport(facts: ReportFact[], spec: ReportSpec, now: Date = new Date()): ReportResult {
  const filtered = applyReportFilters(facts, spec.filters);
  const computeAll = (group: ReportFact[]): Partial<Record<ReportMetricKey, ReportMetricValue>> => {
    const values: Partial<Record<ReportMetricKey, ReportMetricValue>> = {};
    for (const metric of spec.metrics) values[metric] = computeMetric(group, metric, now);
    return values;
  };

  const rows: ReportRow[] = [];
  const groupBy = spec.groupBy;
  if (groupBy) {
    const groups = new Map<string, ReportFact[]>();
    for (const fact of filtered) {
      for (const key of dimensionKeys(fact, groupBy)) {
        const bucket = groups.get(key) ?? [];
        bucket.push(fact);
        groups.set(key, bucket);
      }
    }
    const sortedKeys = [...groups.keys()].sort((a, b) => {
      if (isDateDimension(groupBy)) return a.localeCompare(b);
      if (a === NO_VALUE) return 1;
      if (b === NO_VALUE) return -1;
      const primary = spec.metrics[0];
      const valueOf = (key: string) => Number(computeMetric(groups.get(key) as ReportFact[], primary, now) ?? 0);
      const byMetric = valueOf(b) - valueOf(a);
      return byMetric || a.localeCompare(b);
    });
    for (const key of sortedKeys) {
      const group = groups.get(key) as ReportFact[];
      rows.push({ key, label: dimensionLabel(groupBy, key), values: computeAll(group) });
    }
  }

  return {
    generatedAt: now.toISOString(),
    period: spec.period,
    metrics: [...spec.metrics],
    groupBy: spec.groupBy,
    rows,
    totals: computeAll(filtered),
    factCount: filtered.length,
  };
}
