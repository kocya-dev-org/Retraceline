import { expect, test } from "vitest";
import type { Issue } from "@/db/schema";
import { assigneesOf } from "./assignees";
import { closeHours, isOpenBefore, summarizeLabels } from "./issues";

const at = (day: number) => `2026-06-${String(day).padStart(2, "0")}T00:00:00Z`;

function issue(changes: Partial<Issue> = {}): Issue {
  return {
    id: "I",
    repoId: "R",
    number: 1,
    title: "",
    url: "",
    createdAt: at(2),
    updatedAt: at(2),
    closedAt: null,
    author: { login: "alice", isBot: false },
    assignees: [],
    labels: [],
    state: "OPEN",
    stateReason: null,
    events: [],
    ...changes,
  };
}

test("再オープンの履歴から、各時点でオープンだったかを求める", () => {
  const item = issue({
    closedAt: at(8),
    // 順番が前後していても、日時で判断する
    events: [
      { type: "closed", at: at(8) },
      { type: "closed", at: at(4) },
      { type: "reopened", at: at(6) },
      { type: "labeled", at: at(7), label: "bug" },
    ],
  });
  const days = [2, 3, 4, 5, 6, 7, 8, 9];
  expect(days.filter((day) => isOpenBefore(item, at(day)))).toEqual([3, 4, 7, 8]);
  expect(closeHours(item)).toBe(6 * 24);
});

test("クローズの履歴がなければ、クローズ日時で判断する", () => {
  const item = issue({ closedAt: at(4) });
  expect(isOpenBefore(item, at(4))).toBe(true);
  expect(isOpenBefore(item, at(5))).toBe(false);
  expect(isOpenBefore(issue(), at(30))).toBe(true);
  expect(closeHours(issue())).toBeNull();
});

test("ラベルごとに、作成数、オープン数、付いた回数を数える", () => {
  const bug = { name: "bug", color: "ff0000" };
  const items = [
    issue({ labels: [bug], events: [{ type: "labeled", at: at(3), label: "bug" }] }),
    issue({ createdAt: at(1), labels: [bug], closedAt: at(3) }),
    // 後から外したラベルも、付いた回数には入る
    issue({ events: [{ type: "labeled", at: at(3), label: "wip" }] }),
  ];
  const summary = summarizeLabels(items, { from: at(2), to: at(10) }).map(
    ({ name, created, open, added }) => [name, created.length, open.length, added],
  );
  expect(summary).toEqual([
    ["bug", 1, 1, 1],
    ["wip", 0, 0, 1],
  ]);
});

test("担当者がいない Issue は、作成者ではなく「担当者なし」とする", () => {
  expect(assigneesOf(issue())).toEqual(["担当者なし"]);
});
