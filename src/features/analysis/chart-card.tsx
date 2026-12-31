import { useId, useRef, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card } from "@/components/ui/card";
import type { PullRequest } from "@/db/schema";
import { formatNumber } from "@/lib/format";
import { PullRequestList } from "./pull-request-list";

export type Series = { label: string; values: (number | null)[] };
/** 選んだ区間の内訳として並べる一覧 */
export type Detail = { label: string; groups: PullRequest[][] };

type Props = {
  title: string;
  description?: string;
  /** 横軸の区間。label は軸に、title は表と一覧に出す */
  points: readonly { label?: string; title: string }[];
  /** 表の 1 列目の見出し */
  pointName?: string;
  series: Series[];
  details: Detail[];
  kind?: "bar" | "line";
  stacked?: boolean;
  /** 縦軸の最大値を 100% に固定する */
  percent?: boolean;
  format?: (value: number | null) => string;
};

const colors = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)"];
const AXIS_WIDTH = 56;
const MARGIN_RIGHT = 8;
const axis = { fill: "var(--muted-foreground)", fontSize: 12 };

/** active と activeIndex は Recharts が渡す */
function ChartTooltip({
  active,
  activeIndex,
  points,
  series,
  format,
}: Required<Pick<Props, "points" | "series" | "format">> & {
  active?: boolean;
  activeIndex?: number | string | null;
}) {
  const index = Number(activeIndex ?? -1);
  const point = points[index];
  if (!active || !point) return null;
  return (
    <div className="rounded-md border bg-popover p-2 text-xs text-popover-foreground shadow-md">
      <p className="mb-1 text-muted-foreground">{point.title}</p>
      {series.map(({ label, values }, key) => (
        <p key={label} className="flex items-center gap-2">
          <span className="h-0.5 w-3" style={{ background: colors[key] }} />
          <strong>{format(values[index] ?? null)}</strong>
          <span className="text-muted-foreground">{label}</span>
        </p>
      ))}
    </div>
  );
}

export function ChartCard({
  title,
  description,
  points,
  pointName = "期間",
  series,
  details,
  kind = "bar",
  stacked = false,
  percent = false,
  format = formatNumber,
}: Props) {
  const headingId = useId();
  const [selected, setSelected] = useState<string | null>(null);
  // 条件が変わって区間がなくなったら、選択もなくなる
  const index = points.findIndex((point) => point.title === selected);
  const plot = useRef<HTMLDivElement>(null);

  // Recharts の選択中の区間は少し遅れて決まり、タップでは間に合わない。押した位置から求める
  function selectAt(clientX: number) {
    if (!plot.current) return;
    const { left, width } = plot.current.getBoundingClientRect();
    const ratio = (clientX - left - AXIS_WIDTH) / (width - AXIS_WIDTH - MARGIN_RIGHT);
    setSelected(points[Math.floor(ratio * points.length)]?.title ?? null);
  }

  const data = points.map((point, position) => ({
    title: point.title,
    label: point.label ?? point.title,
    ...Object.fromEntries(series.map(({ values }, key) => [`s${key}`, values[position] ?? null])),
  }));

  return (
    <Card aria-labelledby={headingId}>
      <h2 id={headingId} className="font-semibold">
        {title}
      </h2>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      {series.length > 1 && (
        <ul aria-label="凡例" className="mt-3 flex flex-wrap gap-4 text-sm text-muted-foreground">
          {series.map(({ label }, key) => (
            <li key={label} className="flex items-center gap-1.5">
              <span
                aria-hidden
                className={kind === "line" ? "h-0.5 w-4" : "size-3 rounded-sm"}
                style={{ background: colors[key] }}
              />
              {label}
            </li>
          ))}
        </ul>
      )}
      {/* 同じ値を下の表で読めるため、読み上げの対象から外す */}
      <div
        ref={plot}
        aria-hidden
        className="mt-4 h-60 text-sm [&_.recharts-surface]:cursor-pointer"
      >
        <ResponsiveContainer>
          <ComposedChart
            data={data}
            accessibilityLayer={false}
            margin={{ top: 8, right: MARGIN_RIGHT, bottom: 0, left: 0 }}
            barGap={2}
            onClick={(_, event) => selectAt(event.clientX)}
          >
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis dataKey="label" scale="band" tick={axis} tickLine={false} minTickGap={16} />
            <YAxis
              width={AXIS_WIDTH}
              tick={axis}
              tickLine={false}
              axisLine={false}
              allowDecimals={kind === "line" || percent}
              domain={percent ? [0, 1] : [0, "auto"]}
              tickFormatter={format}
            />
            <Tooltip
              isAnimationActive={false}
              cursor={
                kind === "line"
                  ? { stroke: "var(--muted-foreground)" }
                  : { fill: "var(--muted)", opacity: 0.6 }
              }
              content={<ChartTooltip points={points} series={series} format={format} />}
            />
            {series.map(({ label }, key) =>
              kind === "line" ? (
                <Line
                  key={label}
                  dataKey={`s${key}`}
                  stroke={colors[key]}
                  strokeWidth={2}
                  dot={{ r: 4, fill: colors[key], stroke: "var(--card)", strokeWidth: 2 }}
                  connectNulls
                  isAnimationActive={false}
                />
              ) : (
                <Bar
                  key={label}
                  dataKey={`s${key}`}
                  fill={colors[key]}
                  maxBarSize={24}
                  isAnimationActive={false}
                  {...(stacked
                    ? { stackId: "all", stroke: "var(--card)", strokeWidth: 1 }
                    : { radius: [4, 4, 0, 0] as const })}
                />
              ),
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-muted-foreground">表で見る</summary>
        <div className="mt-2 max-h-80 overflow-auto">
          <table className="w-full text-right tabular-nums">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className="border-b">
                <th scope="col" className="py-1 text-left font-medium">
                  {pointName}
                </th>
                {series.map(({ label }) => (
                  <th key={label} scope="col" className="px-2 py-1 font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {points.map((point, position) => (
                <tr key={point.title} className="border-b last:border-0">
                  <th scope="row" className="py-1 text-left font-normal">
                    <button
                      type="button"
                      className="underline-offset-4 hover:underline"
                      onClick={() => setSelected(point.title)}
                    >
                      {point.title}
                    </button>
                  </th>
                  {series.map(({ label, values }) => (
                    <td key={label} className="px-2 py-1">
                      {format(values[position] ?? null)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      {index >= 0 && (
        <PullRequestList
          title={points[index]?.title ?? ""}
          details={details.map(({ label, groups }) => ({ label, items: groups[index] ?? [] }))}
          onClose={() => setSelected(null)}
        />
      )}
    </Card>
  );
}
