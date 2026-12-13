import { z } from "zod";
import { REPORT_DIMENSION_KEYS, REPORT_FILTER_DIMENSIONS, REPORT_METRIC_KEYS } from "@contracts/reports";

const reportDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Дата должна быть в формате YYYY-MM-DD")
  .refine((value) => !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime()), "Дата должна быть реальной календарной датой");

export const reportFilterSchema = z.object({
  dimension: z.enum(REPORT_FILTER_DIMENSIONS as [string, ...string[]]),
  values: z.array(z.string().trim().min(1).max(160)).min(1).max(50),
});

export const reportSpecSchema = z.object({
  period: z.object({
    from: reportDateSchema,
    to: reportDateSchema,
  }).refine((period) => period.from <= period.to, "Начало периода должно быть не позже конца")
    .refine((period) => {
      const days = (new Date(`${period.to}T00:00:00Z`).getTime() - new Date(`${period.from}T00:00:00Z`).getTime()) / 86_400_000;
      return days <= 366;
    }, "Период отчёта не может превышать 366 дней"),
  metrics: z.array(z.enum(REPORT_METRIC_KEYS as [string, ...string[]])).min(1, "Выберите хотя бы один показатель").max(REPORT_METRIC_KEYS.length)
    .refine((metrics) => new Set(metrics).size === metrics.length, "Показатели не должны повторяться"),
  groupBy: z.enum(REPORT_DIMENSION_KEYS as [string, ...string[]]).nullable(),
  filters: z.array(reportFilterSchema).max(10),
});
