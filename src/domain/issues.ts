import type { Issue, Timestamp } from "@/db/schema";
import { isWithin, type Span } from "./period";

const HOUR = 60 * 60 * 1000;

/** time の直前にオープンだったか。クローズと再オープンの履歴から求める */
export function isOpenBefore(issue: Issue, time: Timestamp): boolean {
  if (issue.createdAt >= time) return false;
  const last = issue.events
    .filter(({ type, at }) => (type === "closed" || type === "reopened") && at < time)
    .toSorted((a, b) => a.at.localeCompare(b.at))
    .at(-1);
  if (last) return last.type === "reopened";
  return issue.closedAt === null || issue.closedAt >= time;
}

/** 作成から最後のクローズまでの時間(時間単位)。オープンなら null */
export function closeHours({ createdAt, closedAt }: Issue): number | null {
  return closedAt === null ? null : (Date.parse(closedAt) - Date.parse(createdAt)) / HOUR;
}

export type LabelSummary = {
  name: string;
  /** 期間内に作成され、今そのラベルが付いている Issue */
  created: Issue[];
  /** 期間の終わりにオープンで、今そのラベルが付いている Issue */
  open: Issue[];
  /** 期間内にそのラベルを付けた回数 */
  added: number;
};

/** ラベルごとの状況。リポジトリが違っても、同じ名前のラベルはまとめる */
export function summarizeLabels(issues: readonly Issue[], span: Span): LabelSummary[] {
  const summaries = new Map<string, LabelSummary>();
  const summaryOf = (name: string) => {
    const summary = summaries.get(name) ?? { name, created: [], open: [], added: 0 };
    summaries.set(name, summary);
    return summary;
  };
  for (const issue of issues) {
    const created = isWithin(issue.createdAt, span);
    const open = isOpenBefore(issue, span.to);
    if (created || open) {
      for (const { name } of issue.labels) {
        const summary = summaryOf(name);
        if (created) summary.created.push(issue);
        if (open) summary.open.push(issue);
      }
    }
    for (const event of issue.events) {
      if (event.type === "labeled" && isWithin(event.at, span)) summaryOf(event.label).added += 1;
    }
  }
  return [...summaries.values()].toSorted(
    (a, b) =>
      b.created.length - a.created.length ||
      b.open.length - a.open.length ||
      a.name.localeCompare(b.name),
  );
}
