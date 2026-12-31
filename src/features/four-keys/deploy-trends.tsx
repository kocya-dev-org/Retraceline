import type { PullRequest } from "@/db/schema";
import { groupByBucket } from "@/domain/period";
import { leadTimeQuantile } from "@/domain/pull-requests";
import { ChartCard } from "@/features/analysis/chart-card";
import { toDurationChart } from "@/features/analysis/durations";
import type { Analysis } from "@/features/analysis/use-analysis";

type Props = Pick<Analysis<never>, "project" | "repos" | "buckets"> & { deploys: PullRequest[] };

/** デプロイ頻度とリードタイムの推移 */
export function DeployTrends({ project, repos, buckets, deploys }: Props) {
  const groups = groupByBucket(deploys, (item) => item.mergedAt, buckets);
  const quantiles = (ratio: number) => groups.map((group) => leadTimeQuantile(group, ratio));
  const details = [{ label: "デプロイした PR", groups }];
  const branches = repos.map(({ id, name }) => `${name} は ${project.deployBranches[id]}`);

  return (
    <>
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
          { label: "中央値", values: quantiles(0.5) },
          { label: "75パーセンタイル", values: quantiles(0.75) },
        ])}
        details={details}
      />
    </>
  );
}
