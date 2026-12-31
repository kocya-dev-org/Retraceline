import { formatNumber } from "@/lib/format";
import type { Series } from "./chart-card";

/** 時間単位の系列を、グラフ全体で同じ単位(2 日より短ければ時間、それ以上は日)にそろえる */
export function toDurationChart(series: Series[]) {
  const inDays = series.some(({ values }) => values.some((value) => value !== null && value >= 48));
  const unit = inDays ? "日" : "時間";
  return {
    series: series.map(({ label, values }) => ({
      label,
      values: values.map((value) => (value !== null && inDays ? value / 24 : value)),
    })),
    format: (value: number | null) => formatNumber(value) + (value === null ? "" : unit),
  };
}
