import type { ReportSpec } from '@contracts/reports';
import { createRouter, publicQuery } from './middleware';
import { getReportFilterOptionsScenario, runReportScenario } from './services/reportService';
import { reportSpecSchema } from './validation/reports';

export const reportRouter = createRouter({
  run: publicQuery
    .input(reportSpecSchema)
    // Схема проверяет вхождение ключей в справочники, поэтому приведение безопасно.
    .query(({ input }) => runReportScenario(input as ReportSpec)),
  filterOptions: publicQuery.query(() => getReportFilterOptionsScenario()),
});
