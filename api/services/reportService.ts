import type { ReportFilterOptions, ReportResult, ReportSpec } from "@contracts/reports";
import { runReport } from "../domain/reports";
import { getReportFilterOptions, loadReportFacts } from "../queries/reports";

const DAY_MS = 86_400_000;

/** Сценарий «выполнить отчёт»: период → факты → чистая агрегация. */
export async function runReportScenario(spec: ReportSpec): Promise<ReportResult> {
  const from = new Date(`${spec.period.from}T00:00:00Z`);
  const toExclusive = new Date(new Date(`${spec.period.to}T00:00:00Z`).getTime() + DAY_MS);
  const facts = await loadReportFacts(from, toExclusive);
  return runReport(facts, spec);
}

export async function getReportFilterOptionsScenario(): Promise<ReportFilterOptions> {
  return getReportFilterOptions();
}
