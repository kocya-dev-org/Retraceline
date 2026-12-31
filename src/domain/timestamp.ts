import type { Timestamp } from "@/db/schema";

/** GitHub と同じ、秒までの UTC 表記にそろえる */
export function toTimestamp(date: Date): Timestamp {
  return `${date.toISOString().slice(0, 19)}Z`;
}

/** ブラウザのタイムゾーンでの、その日の 0 時 */
export function startOfLocalDay(day: string): Timestamp {
  return toTimestamp(new Date(`${day}T00:00:00`));
}

const pad = (value: number) => String(value).padStart(2, "0");

/** ブラウザのタイムゾーンでの日付(YYYY-MM-DD) */
export function toLocalDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function oneYearBefore(date: Date): string {
  const result = new Date(date);
  result.setFullYear(result.getFullYear() - 1);
  return toLocalDay(result);
}
