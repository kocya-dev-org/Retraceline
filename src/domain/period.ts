import {
  addDays,
  differenceInCalendarDays,
  eachDayOfInterval,
  eachMonthOfInterval,
  eachWeekOfInterval,
  format,
  parseISO,
  subDays,
  subMonths,
} from "date-fns";
import type { Timestamp } from "@/db/schema";
import { toLocalDay, toTimestamp } from "./timestamp";

export const periods = ["1m", "3m", "1y", "custom"] as const;
export type Period = (typeof periods)[number];
export const intervals = ["day", "week", "month"] as const;
export type Interval = (typeof intervals)[number];

/** from 以上、to 未満の時間 */
export type Span = { from: Timestamp; to: Timestamp };
export type Bucket = Span & {
  /** 軸に出す短い表記 */
  label: string;
  /** 表や一覧に出す、年を含む表記 */
  title: string;
};

const months: Record<Exclude<Period, "custom">, number> = { "1m": 1, "3m": 3, "1y": 12 };

/** 期間の最初の日と最後の日。直近の期間は、今日を含めてさかのぼる */
export function resolveDays(
  period: Period,
  today: string,
  custom: { from?: string | undefined; to?: string | undefined },
): { first: string; last: string } {
  if (period !== "custom") {
    return {
      first: toLocalDay(addDays(subMonths(parseISO(today), months[period]), 1)),
      last: today,
    };
  }
  const last = custom.to ?? today;
  const first = custom.from ?? last;
  return first <= last ? { first, last } : { first: last, last: first };
}

/** 直前の、同じ日数の期間 */
export function previousDays(first: string, last: string): { first: string; last: string } {
  const start = parseISO(first);
  const days = differenceInCalendarDays(parseISO(last), start) + 1;
  return { first: toLocalDay(subDays(start, days)), last: toLocalDay(subDays(start, 1)) };
}

const startOf = (day: Date) => toTimestamp(day);

export function toSpan(first: string, last: string): Span {
  return { from: startOf(parseISO(first)), to: startOf(addDays(parseISO(last), 1)) };
}

const starts = {
  day: eachDayOfInterval,
  week: (range: { start: Date; end: Date }) => eachWeekOfInterval(range, { weekStartsOn: 1 }),
  month: eachMonthOfInterval,
};

/** 期間を区切る。両端の区間は、期間からはみ出さないように切り詰める */
export function toBuckets(first: string, last: string, interval: Interval): Bucket[] {
  const range = { start: parseISO(first), end: parseISO(last) };
  const days = starts[interval](range).map((day) => (day < range.start ? range.start : day));
  const { to } = toSpan(first, last);
  return days.map((day, index) => {
    const next = days[index + 1];
    const title = format(day, interval === "month" ? "yyyy/M" : "yyyy/M/d");
    return {
      from: startOf(day),
      to: next ? startOf(next) : to,
      label: interval === "month" ? title : format(day, "M/d"),
      title: interval === "week" ? `${title} からの週` : title,
    };
  });
}

export function isWithin(time: Timestamp | null, span: Span): time is Timestamp {
  return time !== null && time >= span.from && time < span.to;
}

/** 項目を、日時の入る区間ごとに分ける。どの区間にも入らない項目は除く */
export function groupByBucket<T>(
  items: readonly T[],
  timeOf: (item: T) => Timestamp | null,
  buckets: readonly Bucket[],
): T[][] {
  const groups = buckets.map((): T[] => []);
  for (const item of items) {
    const time = timeOf(item);
    const index = time === null ? -1 : buckets.findLastIndex((bucket) => bucket.from <= time);
    const bucket = buckets[index];
    if (bucket && isWithin(time, bucket)) groups[index]?.push(item);
  }
  return groups;
}
