import { useState } from "react";
import { Card } from "@/components/ui/card";
import type { Issue } from "@/db/schema";
import { groupByAssignee } from "@/domain/assignees";
import { closeHours, isOpenBefore, summarizeLabels } from "@/domain/issues";
import { groupByBucket, isWithin } from "@/domain/period";
import { quantile } from "@/domain/stats";
import { AnalysisPage } from "@/features/analysis/analysis-page";
import { ChartCard } from "@/features/analysis/chart-card";
import { toDurationChart } from "@/features/analysis/durations";
import { ItemList } from "@/features/analysis/item-list";
import { Stat, Stats } from "@/features/analysis/stat";
import type { Analysis } from "@/features/analysis/use-analysis";
import { formatHours, formatNumber, formatPercent } from "@/lib/format";

const createdAt = (issue: Issue) => issue.createdAt;
const closedAt = (issue: Issue) => issue.closedAt;

function medianCloseHours(issues: readonly Issue[]): number | null {
  return quantile(
    issues.map(closeHours).filter((hours) => hours !== null),
    0.5,
  );
}

const cell = "px-2 py-1.5";
const heading = `${cell} font-medium`;
const firstCell = "py-1.5 text-left font-normal";
const firstHeading = "py-1.5 text-left font-medium";

function LabelTable({ issues, span }: Analysis<"issues">) {
  const [selected, setSelected] = useState<string | null>(null);
  const unlabeled = issues.filter((issue) => issue.labels.length === 0);
  const rows = [
    ...summarizeLabels(issues, span).map((summary) => ({
      ...summary,
      key: `label:${summary.name}`,
    })),
    {
      key: "unlabeled",
      name: "ラベルなし",
      created: unlabeled.filter((issue) => isWithin(issue.createdAt, span)),
      open: unlabeled.filter((issue) => isOpenBefore(issue, span.to)),
      added: null,
    },
  ];
  const current = rows.find(({ key }) => key === selected);

  return (
    <Card>
      <h2 className="font-semibold">ラベル別</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        「作成」と「オープン」は、今付いているラベルで数えます。ラベルが複数ある Issue
        はそれぞれに数えます。
      </p>
      <div className="mt-3 max-h-96 overflow-auto">
        <table aria-label="ラベル別" className="w-full text-right text-sm tabular-nums">
          <thead>
            <tr className="border-b whitespace-nowrap">
              <th scope="col" className={firstHeading}>
                ラベル
              </th>
              <th scope="col" className={heading}>
                期間内に作成
              </th>
              <th scope="col" className={heading}>
                期間の終わりにオープン
              </th>
              <th scope="col" className={heading}>
                期間内に付けた回数
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ key, name, created, open, added }) => (
              <tr key={key} className="border-b last:border-0">
                <th scope="row" className={firstCell}>
                  <button
                    type="button"
                    className="text-left underline-offset-4 hover:underline"
                    onClick={() => setSelected(key)}
                  >
                    {name}
                  </button>
                </th>
                <td className={cell}>{formatNumber(created.length)}</td>
                <td className={cell}>{formatNumber(open.length)}</td>
                <td className={cell}>{formatNumber(added)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {current && (
        <ItemList
          title={current.name}
          details={[
            { label: "期間内に作成", items: current.created },
            { label: "期間の終わりにオープン", items: current.open },
          ]}
          onClose={() => setSelected(null)}
        />
      )}
    </Card>
  );
}

function AssigneeTable({ issues: all, span }: Analysis<"issues">) {
  const rows = [...groupByAssignee(all)]
    .map(([name, issues]) => ({
      name,
      created: issues.filter((issue) => isWithin(issue.createdAt, span)).length,
      closed: issues.filter((issue) => isWithin(issue.closedAt, span)),
      open: issues.filter((issue) => isOpenBefore(issue, span.to)).length,
    }))
    .filter(({ created, closed, open }) => created + closed.length + open > 0)
    .toSorted((a, b) => b.open - a.open || a.name.localeCompare(b.name));

  return (
    <Card>
      <h2 className="font-semibold">担当者別</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        担当者が複数いる Issue はそれぞれに数えるため、合計は全体と一致しないことがあります。
      </p>
      <div className="mt-3 overflow-x-auto">
        <table aria-label="担当者別" className="w-full text-right text-sm tabular-nums">
          <thead>
            <tr className="border-b whitespace-nowrap">
              <th scope="col" className={firstHeading}>
                担当者
              </th>
              {["作成", "クローズ", "オープン残数", "クローズまで(中央値)"].map((label) => (
                <th key={label} scope="col" className={heading}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ name, created, closed, open }) => (
              <tr key={name} className="border-b last:border-0">
                <th scope="row" className={firstCell}>
                  {name}
                </th>
                <td className={cell}>{formatNumber(created)}</td>
                <td className={cell}>{formatNumber(closed.length)}</td>
                <td className={cell}>{formatNumber(open)}</td>
                <td className={cell}>{formatHours(medianCloseHours(closed))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Issues(analysis: Analysis<"issues">) {
  const { issues, span, buckets } = analysis;
  const created = issues.filter((issue) => isWithin(issue.createdAt, span));
  const closed = issues.filter((issue) => isWithin(issue.closedAt, span));
  const closedGroups = groupByBucket(closed, closedAt, buckets);
  const flows = [
    { label: "作成", groups: groupByBucket(created, createdAt, buckets) },
    { label: "クローズ", groups: closedGroups },
  ];
  const openGroups = buckets.map(({ to }) => issues.filter((issue) => isOpenBefore(issue, to)));
  const unlabeled = created.filter((issue) => issue.labels.length === 0).length;

  return (
    <>
      <Stats>
        <Stat label="作成" value={formatNumber(created.length)} />
        <Stat
          label="クローズ"
          value={formatNumber(closed.length)}
          note={`クローズまでの中央値は ${formatHours(medianCloseHours(closed))}`}
        />
        <Stat
          label="オープン残数"
          value={formatNumber(openGroups.at(-1)?.length ?? 0)}
          note="期間の終わりの時点"
        />
        <Stat
          label="ラベルなしの割合"
          value={formatPercent(created.length === 0 ? null : unlabeled / created.length)}
          note="期間内に作成した Issue のうち"
        />
      </Stats>
      <ChartCard
        title="作成とクローズの推移"
        description="クローズした後に再オープンした Issue は、最後にクローズした日時で数えます。"
        points={buckets}
        series={flows.map(({ label, groups }) => ({
          label,
          values: groups.map((group) => group.length),
        }))}
        details={flows}
      />
      <ChartCard
        title="オープン残数の推移"
        description="各区間の終わりにオープンだった Issue の数。再オープンの履歴も反映します。"
        kind="line"
        points={buckets}
        series={[{ label: "オープン残数", values: openGroups.map((group) => group.length) }]}
        details={[{ label: "オープンの Issue", groups: openGroups }]}
      />
      <ChartCard
        title="クローズまでの日数"
        description="その区間にクローズした Issue の、作成から最後のクローズまでの中央値。"
        kind="line"
        points={buckets}
        {...toDurationChart([{ label: "中央値", values: closedGroups.map(medianCloseHours) }])}
        details={[{ label: "クローズした Issue", groups: closedGroups }]}
      />
      <LabelTable {...analysis} />
      <AssigneeTable {...analysis} />
    </>
  );
}

const kinds = ["issues"] as const;

export function IssuesPage() {
  return (
    <AnalysisPage title="Issue" kinds={kinds}>
      {(analysis) => <Issues {...analysis} />}
    </AnalysisPage>
  );
}
