import { isWithin } from "@/domain/period";
import { groupByLeadTime, isDeploy, leadTimeBins, leadTimeQuantile } from "@/domain/pull-requests";
import { AnalysisPage } from "@/features/analysis/analysis-page";
import { ChartCard } from "@/features/analysis/chart-card";
import { Stat, Stats } from "@/features/analysis/stat";
import type { Analysis } from "@/features/analysis/use-analysis";
import { formatHours, formatNumber } from "@/lib/format";
import { DeployTrends } from "./deploy-trends";

const WEEK = 7 * 24 * 60 * 60 * 1000;

function FourKeys(analysis: Analysis<"pullRequests">) {
  const { project, pullRequests, span } = analysis;
  const deploys = pullRequests.filter(
    (item) => isDeploy(item, project) && isWithin(item.mergedAt, span),
  );
  const weeks = (Date.parse(span.to) - Date.parse(span.from)) / WEEK;
  const bins = groupByLeadTime(deploys);

  return (
    <>
      <Stats>
        <Stat label="デプロイ回数" value={formatNumber(deploys.length)} />
        <Stat label="1週あたりのデプロイ" value={formatNumber(deploys.length / weeks)} />
        <Stat label="リードタイム(中央値)" value={formatHours(leadTimeQuantile(deploys, 0.5))} />
        <Stat
          label="リードタイム(75パーセンタイル)"
          value={formatHours(leadTimeQuantile(deploys, 0.75))}
          note="4件に3件は、これ以下"
        />
      </Stats>
      <DeployTrends {...analysis} deploys={deploys} />
      <ChartCard
        title="リードタイムの分布"
        points={leadTimeBins}
        pointName="リードタイム"
        series={[{ label: "PR", values: bins.map((group) => group.length) }]}
        details={[{ label: "デプロイした PR", groups: bins }]}
      />
    </>
  );
}

const kinds = ["pullRequests"] as const;

export function FourKeysPage() {
  return (
    <AnalysisPage title="Four Keys" kinds={kinds}>
      {(analysis) => <FourKeys {...analysis} />}
    </AnalysisPage>
  );
}
