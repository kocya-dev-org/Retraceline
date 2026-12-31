import { AnalysisPage } from "@/features/analysis/analysis-page";
import { ChartCard } from "@/features/analysis/chart-card";
import { Stat, Stats } from "@/features/analysis/stat";
import { toDurationChart } from "@/features/analysis/durations";
import type { Analysis } from "@/features/analysis/use-analysis";
import { groupByBucket, isWithin } from "@/domain/period";
import { groupByLeadTime, isDeploy, leadTimeBins, leadTimeHours } from "@/domain/pull-requests";
import { quantile } from "@/domain/stats";
import type { PullRequest } from "@/db/schema";
import { formatHours, formatNumber } from "@/lib/format";

const WEEK = 7 * 24 * 60 * 60 * 1000;

const leadTimes = (items: PullRequest[]) =>
  items.map(leadTimeHours).filter((hours) => hours !== null);

function FourKeys({ project, repos, items, span, buckets }: Analysis<"pullRequests">) {
  const deploys = items.filter((item) => isDeploy(item, project) && isWithin(item.mergedAt, span));
  const groups = groupByBucket(deploys, (item) => item.mergedAt, buckets);
  const hours = leadTimes(deploys);
  const weeks = (Date.parse(span.to) - Date.parse(span.from)) / WEEK;
  const percentiles = (ratio: number) => groups.map((group) => quantile(leadTimes(group), ratio));
  const bins = groupByLeadTime(deploys);
  const details = [{ label: "デプロイした PR", groups }];
  const branches = repos.map(({ id, name }) => `${name} は ${project.deployBranches[id]}`);

  return (
    <>
      <Stats>
        <Stat label="デプロイ回数" value={formatNumber(deploys.length)} />
        <Stat label="1週あたりのデプロイ" value={formatNumber(deploys.length / weeks)} />
        <Stat label="リードタイム(中央値)" value={formatHours(quantile(hours, 0.5))} />
        <Stat
          label="リードタイム(75パーセンタイル)"
          value={formatHours(quantile(hours, 0.75))}
          note="4件に3件は、これ以下"
        />
      </Stats>
      <ChartCard
        title="デプロイ頻度"
        description={`デプロイ対象ブランチへの PR のマージ数(${branches.join("、")})。直接の push は含みません。`}
        points={buckets}
        series={[{ label: "デプロイ", values: groups.map((group) => group.length) }]}
        details={details}
      />
      <ChartCard
        title="変更のリードタイム"
        description="デプロイした PR の、最も早いコミットからマージまでの時間。"
        kind="line"
        points={buckets}
        {...toDurationChart([
          { label: "中央値", values: percentiles(0.5) },
          { label: "75パーセンタイル", values: percentiles(0.75) },
        ])}
        details={details}
      />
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

export function FourKeysPage() {
  return (
    <AnalysisPage title="Four Keys" kind="pullRequests">
      {(analysis) => <FourKeys {...analysis} />}
    </AnalysisPage>
  );
}
