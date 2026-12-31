import { type Overview, summarize } from "@/domain/overview";
import { AnalysisPage } from "@/features/analysis/analysis-page";
import { Stat, Stats } from "@/features/analysis/stat";
import type { Analysis } from "@/features/analysis/use-analysis";
import { DeployTrends } from "@/features/four-keys/deploy-trends";
import { formatHours, formatNumber, formatPercent } from "@/lib/format";

type Format = (value: number | null) => string;
type Metric = {
  label: string;
  valueOf: (overview: Overview) => number | null;
  format: Format;
  /** 差の表記。省略すると format を使う */
  formatDifference?: Format;
};

const count = (label: string, valueOf: Metric["valueOf"]): Metric => ({
  label,
  valueOf,
  format: formatNumber,
});

const metrics: Metric[] = [
  count("デプロイ回数", ({ deploys }) => deploys.length),
  { label: "リードタイム(中央値)", valueOf: ({ leadTime }) => leadTime, format: formatHours },
  count("マージした PR", ({ merged }) => merged),
  {
    label: "AI協業の割合",
    valueOf: ({ aiShare }) => aiShare,
    format: formatPercent,
    formatDifference: (value) => formatPercent(value).replace("%", "ポイント"),
  },
  count("レビューされた PR", ({ reviewed }) => reviewed),
  count("作成した Issue", ({ issuesCreated }) => issuesCreated),
  count("クローズした Issue", ({ issuesClosed }) => issuesClosed),
  count("オープンの Issue", ({ issuesOpen }) => issuesOpen),
];

/** 「前の期間 5(+3)」の形。どちらかの値がなければ差は出さない */
function compare(
  { valueOf, format, formatDifference = format }: Metric,
  current: Overview,
  previous: Overview,
): string {
  const before = valueOf(previous);
  const value = valueOf(current);
  const text = `前の期間 ${format(before)}`;
  if (before === null || value === null) return text;
  const difference = value - before;
  const amount = formatDifference(Math.abs(difference));
  if (difference === 0 || amount === formatDifference(0)) return `${text}(±0)`;
  return `${text}(${difference > 0 ? "+" : "−"}${amount})`;
}

function OverviewContent(analysis: Analysis<"pullRequests" | "issues">) {
  const current = summarize(analysis, analysis.span);
  const previous = analysis.previous && summarize(analysis, analysis.previous);
  return (
    <>
      <Stats>
        {metrics.map((metric) => (
          <Stat
            key={metric.label}
            label={metric.label}
            value={metric.format(metric.valueOf(current))}
            {...(previous && { note: compare(metric, current, previous) })}
          />
        ))}
      </Stats>
      <p className="text-sm text-muted-foreground">
        前の期間は、選んだ期間の直前の同じ日数です。オープンの Issue
        は、期間の終わりの時点の数です。
      </p>
      <DeployTrends {...analysis} deploys={current.deploys} />
    </>
  );
}

const kinds = ["pullRequests", "issues"] as const;

export function OverviewPage() {
  return (
    <AnalysisPage title="概要" kinds={kinds} compare>
      {(analysis) => <OverviewContent {...analysis} />}
    </AnalysisPage>
  );
}
