import { type Interval, intervals, type Period, periods } from "@/domain/period";

/** URL に持つ、分析画面の条件。既定値のものは書かない */
export type AnalysisSearch = {
  project?: string | undefined;
  period?: Period | undefined;
  from?: string | undefined;
  to?: string | undefined;
  interval?: Interval | undefined;
  assignee?: string | undefined;
};

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined);
const day = (value: unknown) =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))
    ? value
    : undefined;

/** URL は手で書き換えられるため、使えない値は捨てて既定値に戻す */
export function validateSearch(search: Record<string, unknown>): AnalysisSearch {
  return {
    project: text(search["project"]),
    period: periods.find((period) => period === search["period"]),
    from: day(search["from"]),
    to: day(search["to"]),
    interval: intervals.find((interval) => interval === search["interval"]),
    assignee: text(search["assignee"]),
  };
}
