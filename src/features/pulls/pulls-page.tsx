import { useState } from "react";
import { SelectField } from "@/components/select-field";
import { Card } from "@/components/ui/card";
import type { PullRequest } from "@/db/schema";
import { countByWorker, type Measure, measures, shareOf, type Worker, workers } from "@/domain/ai";
import { groupByBucket, isWithin } from "@/domain/period";
import { assigneesOf } from "@/domain/pull-requests";
import { quantile, sum } from "@/domain/stats";
import { AnalysisPage } from "@/features/analysis/analysis-page";
import { ChartCard } from "@/features/analysis/chart-card";
import { Stat, Stats } from "@/features/analysis/stat";
import type { Analysis } from "@/features/analysis/use-pull-requests";
import { formatNumber, formatPercent } from "@/lib/format";

const workerLabels: Record<Worker, string> = {
  ai: "AI協業",
  human: "人のみ",
  automation: "自動化",
};
const measureLabels: Record<Measure, string> = {
  pullRequests: "PR の件数",
  lines: "変更行数",
  commits: "コミット数",
};

const measureNotes: Record<Measure, string> = {
  pullRequests: "マージした PR の件数",
  lines: "マージした PR の変更行数",
  commits: "マージした PR のコミット数",
};

const createdAt = (item: PullRequest) => item.createdAt;
const mergedAt = (item: PullRequest) => item.mergedAt;
const abandonedAt = (item: PullRequest) => (item.mergedAt === null ? item.closedAt : null);

const sizes = [
  { label: "変更ファイル数", valueOf: (item: PullRequest) => item.changedFiles },
  { label: "追加行数", valueOf: (item: PullRequest) => item.additions },
  { label: "削除行数", valueOf: (item: PullRequest) => item.deletions },
];

const cell = "px-2 py-1.5";

function AssigneeTable({ pullRequests, span, classifier }: Analysis) {
  const byAssignee = new Map<string, PullRequest[]>();
  for (const item of pullRequests) {
    for (const name of assigneesOf(item)) {
      byAssignee.set(name, [...(byAssignee.get(name) ?? []), item]);
    }
  }
  const rows = [...byAssignee]
    .map(([name, items]) => {
      const merged = items.filter((item) => isWithin(mergedAt(item), span));
      return {
        name,
        created: items.filter((item) => isWithin(createdAt(item), span)).length,
        merged,
        abandoned: items.filter((item) => isWithin(abandonedAt(item), span)).length,
        aiShare: shareOf(countByWorker(merged, classifier, "pullRequests"), "ai"),
      };
    })
    .filter(({ created, merged, abandoned }) => created + merged.length + abandoned > 0)
    .toSorted((a, b) => b.merged.length - a.merged.length || a.name.localeCompare(b.name));

  return (
    <Card>
      <h2 className="font-semibold">担当者別</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        担当者がいない PR は、作成者を担当者とみなします。担当者が複数いる PR
        はそれぞれに数えるため、合計は全体と一致しないことがあります。
      </p>
      <div className="mt-3 overflow-x-auto">
        <table aria-label="担当者別" className="w-full text-right text-sm tabular-nums">
          <thead>
            <tr className="border-b whitespace-nowrap">
              <th scope="col" className="py-1.5 text-left font-medium">
                担当者
              </th>
              {[
                "作成",
                "マージ",
                "マージせずクローズ",
                ...sizes.map(({ label }) => label),
                "AI協業の割合",
              ].map((label) => (
                <th key={label} scope="col" className={`${cell} font-medium`}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ name, created, merged, abandoned, aiShare }) => (
              <tr key={name} className="border-b last:border-0">
                <th scope="row" className="py-1.5 text-left font-normal">
                  {name}
                </th>
                <td className={cell}>{formatNumber(created)}</td>
                <td className={cell}>{formatNumber(merged.length)}</td>
                <td className={cell}>{formatNumber(abandoned)}</td>
                {sizes.map(({ label, valueOf }) => (
                  <td key={label} className={cell}>
                    {formatNumber(sum(merged.map(valueOf)))}
                  </td>
                ))}
                <td className={cell}>{formatPercent(aiShare)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Pulls(analysis: Analysis) {
  const { pullRequests, span, buckets, classifier } = analysis;
  const [measure, setMeasure] = useState<Measure>("pullRequests");
  const merged = pullRequests.filter((item) => isWithin(item.mergedAt, span));
  const mergedGroups = groupByBucket(merged, mergedAt, buckets);
  const flows = [
    { label: "作成", groups: groupByBucket(pullRequests, createdAt, buckets) },
    { label: "マージ", groups: mergedGroups },
    { label: "マージせずクローズ", groups: groupByBucket(pullRequests, abandonedAt, buckets) },
  ];
  const share = (key: Measure) =>
    formatPercent(shareOf(countByWorker(merged, classifier, key), "ai"));
  const totals = mergedGroups.map((group) => countByWorker(group, classifier, measure));

  return (
    <>
      <Stats>
        {flows.map(({ label, groups }) => (
          <Stat key={label} label={label} value={formatNumber(groups.flat().length)} />
        ))}
        <Stat
          label="AI協業の割合"
          value={share("pullRequests")}
          note={`変更行数では ${share("lines")}、コミット数では ${share("commits")}`}
        />
      </Stats>
      <ChartCard
        title="作成とマージの推移"
        points={buckets}
        series={flows.map(({ label, groups }) => ({
          label,
          values: groups.map((group) => group.length),
        }))}
        details={flows}
      />
      <div className="space-y-3">
        <SelectField
          label="AI協業の割合の数え方"
          value={measure}
          options={measures.map((value) => ({ value, label: measureLabels[value] }))}
          onChange={(event) =>
            setMeasure(measures.find((value) => value === event.target.value) ?? "pullRequests")
          }
        />
        <ChartCard
          title="AI協業の割合"
          description={`${measureNotes[measure]}に占める割合。AI の記載がないコミットは「人のみ」と数えるため、AI協業は少なめに出ます。`}
          stacked
          percent
          points={buckets}
          series={workers.map((worker) => ({
            label: workerLabels[worker],
            values: totals.map((total) => shareOf(total, worker)),
          }))}
          details={workers.map((worker) => ({
            label: workerLabels[worker],
            groups: mergedGroups.map((group) =>
              group.filter((item) => classifier.pullRequest(item) === worker),
            ),
          }))}
          format={formatPercent}
        />
      </div>
      <ChartCard
        title="変更行数の推移"
        description="マージした PR の、追加行数と削除行数の合計。"
        points={buckets}
        series={[
          {
            label: "追加行数",
            values: mergedGroups.map((group) => sum(group.map((item) => item.additions))),
          },
          {
            label: "削除行数",
            values: mergedGroups.map((group) => sum(group.map((item) => item.deletions))),
          },
        ]}
        details={[{ label: "マージした PR", groups: mergedGroups }]}
      />
      <Card>
        <h2 className="font-semibold">変更の大きさ</h2>
        <table aria-label="変更の大きさ" className="mt-3 w-full text-right text-sm tabular-nums">
          <thead>
            <tr className="border-b">
              <th scope="col" className="py-1.5 text-left font-medium">
                マージした PR
              </th>
              <th scope="col" className={`${cell} font-medium`}>
                合計
              </th>
              <th scope="col" className={`${cell} font-medium`}>
                中央値
              </th>
            </tr>
          </thead>
          <tbody>
            {sizes.map(({ label, valueOf }) => {
              const values = merged.map(valueOf);
              return (
                <tr key={label} className="border-b last:border-0">
                  <th scope="row" className="py-1.5 text-left font-normal">
                    {label}
                  </th>
                  <td className={cell}>{formatNumber(sum(values))}</td>
                  <td className={cell}>{formatNumber(quantile(values, 0.5))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      <AssigneeTable {...analysis} />
    </>
  );
}

export function PullsPage() {
  return <AnalysisPage title="PR">{(analysis) => <Pulls {...analysis} />}</AnalysisPage>;
}
