import { useState } from "react";
import { SelectField } from "@/components/select-field";
import { Card } from "@/components/ui/card";
import { UNKNOWN } from "@/domain/assignees";
import { isWithin } from "@/domain/period";
import { type ReviewSummary, summarizeReviews } from "@/domain/reviews";
import { AnalysisPage } from "@/features/analysis/analysis-page";
import { ItemList } from "@/features/analysis/item-list";
import { Stat, Stats } from "@/features/analysis/stat";
import type { Analysis } from "@/features/analysis/use-analysis";
import { formatNumber, formatPercent } from "@/lib/format";

const units = [
  { value: "count", label: "件数" },
  { value: "share", label: "割合" },
];

function Matrix({ summary }: { summary: ReviewSummary }) {
  const [unit, setUnit] = useState("count");
  const [selected, setSelected] = useState<{ reviewer: string; assignee: string } | null>(null);
  const { reviewers, assignees, reviewed } = summary;
  const valueOf = (reviewer: string, assignee: (typeof assignees)[number]) => {
    const count = reviewed(reviewer, assignee.name).length;
    return unit === "share" ? count / assignee.items.length : count;
  };
  const max = Math.max(
    ...reviewers.flatMap(({ name }) => assignees.map((assignee) => valueOf(name, assignee))),
  );
  const items = selected ? reviewed(selected.reviewer, selected.assignee) : [];

  return (
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-semibold">誰が誰の PR をレビューしたか</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {unit === "share"
              ? "担当者のレビュー済み PR のうち、その人がレビューした割合。1つの PR を複数の人がレビューするため、列の合計は100%を超えることがあります。"
              : "レビューした PR の件数。同じ PR を何度レビューしても1件と数えます。"}
          </p>
        </div>
        <SelectField
          label="表示"
          value={unit}
          options={units}
          onChange={(event) => setUnit(event.target.value)}
        />
      </div>
      <div className="mt-4 max-h-[32rem] overflow-auto">
        <table aria-label="レビュアーと担当者" className="text-center text-sm tabular-nums">
          <thead>
            <tr>
              <th scope="col" className="p-2 text-left font-medium whitespace-nowrap">
                レビュアー \ 担当者
              </th>
              {assignees.map(({ name }) => (
                <th key={name} scope="col" className="p-2 font-medium whitespace-nowrap">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {reviewers.map(({ name: reviewer }) => (
              <tr key={reviewer}>
                <th scope="row" className="p-2 text-left font-normal whitespace-nowrap">
                  {reviewer}
                </th>
                {assignees.map((assignee) => {
                  const value = valueOf(reviewer, assignee);
                  if (value === 0) {
                    return (
                      <td key={assignee.name} className="p-0.5 text-muted-foreground">
                        {reviewer === assignee.name ? "–" : 0}
                      </td>
                    );
                  }
                  // 文字が読めるよう、最も濃い色でも背景に半分混ぜる
                  const strength = 10 + (value / max) * 40;
                  return (
                    <td key={assignee.name} className="p-0.5">
                      <button
                        type="button"
                        aria-label={`${reviewer} から ${assignee.name} へのレビュー`}
                        className="h-9 w-full min-w-14 rounded-sm outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        style={{
                          background: `color-mix(in oklab, var(--chart-1) ${strength}%, var(--card))`,
                        }}
                        onClick={() => setSelected({ reviewer, assignee: assignee.name })}
                      >
                        {unit === "share" ? formatPercent(value) : formatNumber(value)}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selected && items.length > 0 && (
        <ItemList
          title={`${selected.reviewer} から ${selected.assignee} へのレビュー`}
          details={[{ label: "レビューした PR", items }]}
          onClose={() => setSelected(null)}
        />
      )}
    </Card>
  );
}

const cell = "px-2 py-1.5";
const columns = ["レビューした PR", "承認", "変更依頼", "コメントのみ"];

function ReviewerTable({
  summary,
  span,
}: {
  summary: ReviewSummary;
  span: Analysis<"pullRequests">["span"];
}) {
  const rows = summary.reviewers.map(({ name, items }) => {
    const states = items.map(
      ({ reviews }) =>
        new Set(
          reviews
            .filter((review) => (review.author?.login ?? UNKNOWN) === name)
            .filter((review) => isWithin(review.submittedAt, span))
            .map(({ state }) => state),
        ),
    );
    return {
      name,
      counts: [
        items.length,
        states.filter((set) => set.has("APPROVED")).length,
        states.filter((set) => set.has("CHANGES_REQUESTED")).length,
        states.filter((set) => set.size === 1 && set.has("COMMENTED")).length,
      ],
    };
  });
  return (
    <Card>
      <h2 className="font-semibold">レビュアー別</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        1つの PR に承認と変更依頼の両方をした場合は、それぞれに数えます。
      </p>
      <div className="mt-3 overflow-x-auto">
        <table aria-label="レビュアー別" className="w-full text-right text-sm tabular-nums">
          <thead>
            <tr className="border-b whitespace-nowrap">
              <th scope="col" className="py-1.5 text-left font-medium">
                レビュアー
              </th>
              {columns.map((label) => (
                <th key={label} scope="col" className={`${cell} font-medium`}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ name, counts }) => (
              <tr key={name} className="border-b last:border-0">
                <th scope="row" className="py-1.5 text-left font-normal">
                  {name}
                </th>
                {columns.map((label, index) => (
                  <td key={label} className={cell}>
                    {formatNumber(counts[index] ?? 0)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Reviews({ pullRequests, span, classifier, assignee }: Analysis<"pullRequests">) {
  const [includeBots, setIncludeBots] = useState(false);
  const summary = summarizeReviews(pullRequests, span, { classifier, includeBots, assignee });
  const [top] = summary.reviewers;
  const total = summary.pullRequests.length;

  return (
    <>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4"
          checked={includeBots}
          onChange={(event) => setIncludeBots(event.target.checked)}
        />
        AI や bot のレビューも含める
      </label>
      <Stats>
        <Stat
          label="レビューされた PR"
          value={formatNumber(total)}
          note="期間内に提出されたレビュー"
        />
        <Stat label="レビュアーの人数" value={formatNumber(summary.reviewers.length)} />
        <Stat
          label="最も多いレビュアーの割合"
          value={formatPercent(top ? top.items.length / total : null)}
          note={top ? `${top.name} が ${top.items.length} 件をレビュー` : "レビューがありません"}
        />
      </Stats>
      {total === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
          選んだ条件に当てはまるレビューはありません。
        </p>
      ) : (
        <>
          <Matrix summary={summary} />
          <ReviewerTable summary={summary} span={span} />
        </>
      )}
    </>
  );
}

const kinds = ["pullRequests"] as const;

export function ReviewsPage() {
  return (
    <AnalysisPage title="レビュー" kinds={kinds}>
      {(analysis) => <Reviews {...analysis} />}
    </AnalysisPage>
  );
}
