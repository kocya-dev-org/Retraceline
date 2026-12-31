import { AnalysisPage } from "@/features/analysis/analysis-page";
import { ChartCard } from "@/features/analysis/chart-card";
import { Stat, Stats } from "@/features/analysis/stat";
import type { Analysis } from "@/features/analysis/use-pull-requests";
import { groupByBucket, isWithin } from "@/domain/period";
import { groupByLeadTime, isDeploy, leadTimeBins, leadTimeHours } from "@/domain/pull-requests";
import { quantile } from "@/domain/stats";
import type { PullRequest } from "@/db/schema";
import { formatHours, formatNumber } from "@/lib/format";

const WEEK = 7 * 24 * 60 * 60 * 1000;

const leadTimes = (items: PullRequest[]) =>
  items.map(leadTimeHours).filter((hours) => hours !== null);

function FourKeys({ project, repos, pullRequests, span, buckets }: Analysis) {
  const deploys = pullRequests.filter(
    (item) => isDeploy(item, project) && isWithin(item.mergedAt, span),
  );
  const groups = groupByBucket(deploys, (item) => item.mergedAt, buckets);
  const hours = leadTimes(deploys);
  const weeks = (Date.parse(span.to) - Date.parse(span.from)) / WEEK;
  const trend = [0.5, 0.75].map((ratio) =>
    groups.map((group) => quantile(leadTimes(group), ratio)),
  );
  // 縦軸の単位が途中で変わらないよう、グラフ全体を時間か日のどちらかにそろえる
  const inDays = trend.flat().some((value) => value !== null && value >= 48);
  const [median = [], upper = []] = trend.map((values) =>
    values.map((value) => (value !== null && inDays ? value / 24 : value)),
  );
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
        series={[
          { label: "中央値", values: median },
          { label: "75パーセンタイル", values: upper },
        ]}
        details={details}
        format={(value) =>
          value === null ? formatNumber(value) : `${formatNumber(value)}${inDays ? "日" : "時間"}`
        }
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
  return <AnalysisPage title="Four Keys">{(analysis) => <FourKeys {...analysis} />}</AnalysisPage>;
}
