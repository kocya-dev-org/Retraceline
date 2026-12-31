import { expect, test } from "vitest";
import { groupByBucket, previousDays, resolveDays, toBuckets } from "./period";
import { startOfLocalDay } from "./timestamp";

test.each([
  ["1m", { first: "2026-05-16", last: "2026-06-15" }],
  ["3m", { first: "2026-03-16", last: "2026-06-15" }],
  ["1y", { first: "2025-06-16", last: "2026-06-15" }],
] as const)("直近の期間 %s は今日を含めてさかのぼる", (period, expected) => {
  expect(resolveDays(period, "2026-06-15", {})).toEqual(expected);
});

test("カスタム期間は、前後が逆でも扱える", () => {
  expect(resolveDays("custom", "2026-06-15", { from: "2026-02-01", to: "2026-01-01" })).toEqual({
    first: "2026-01-01",
    last: "2026-02-01",
  });
});

test("前の期間は、選んだ期間の直前の同じ日数になる", () => {
  expect(previousDays("2026-05-16", "2026-06-15")).toEqual({
    first: "2026-04-15",
    last: "2026-05-15",
  });
  expect(previousDays("2026-03-01", "2026-03-01")).toEqual({
    first: "2026-02-28",
    last: "2026-02-28",
  });
});

test("週は月曜に始まり、両端は期間に合わせて切り詰める", () => {
  // 2026-06-03 は水曜、2026-06-15 は月曜
  const buckets = toBuckets("2026-06-03", "2026-06-15", "week");
  expect(buckets.map(({ label }) => label)).toEqual(["6/3", "6/8", "6/15"]);
  expect(buckets.at(-1)?.to).toBe(startOfLocalDay("2026-06-16"));
});

test("月と日で区切る", () => {
  expect(toBuckets("2025-12-10", "2026-02-01", "month").map(({ label }) => label)).toEqual([
    "2025/12",
    "2026/1",
    "2026/2",
  ]);
  expect(toBuckets("2026-02-27", "2026-03-02", "day")).toHaveLength(4);
});

test("区間の境界の日時は後の区間に入り、期間の外は除く", () => {
  const buckets = toBuckets("2026-06-01", "2026-06-02", "day");
  const times = [
    "2026-05-31T00:00:00Z",
    startOfLocalDay("2026-06-01"),
    startOfLocalDay("2026-06-02"),
    startOfLocalDay("2026-06-03"),
    null,
  ];
  expect(groupByBucket(times, (time) => time, buckets)).toEqual([[times[1]], [times[2]]]);
});
