import { expect, test } from "vitest";
import type { Commit, PullRequest } from "@/db/schema";
import { countByWorker, createClassifier, defaultAiRules, shareOf } from "./ai";
import { assigneesOf } from "./assignees";
import { groupByLeadTime, isDeploy, leadTimeHours } from "./pull-requests";
import { summarizeReviews } from "./reviews";
import { quantile } from "./stats";

const alice = { login: "alice", isBot: false };

function commit(email: string, coAuthor?: string, authoredAt = "2026-06-01T00:00:00Z"): Commit {
  return {
    oid: "a",
    authoredAt,
    author: { name: "Claude", email, login: null },
    coAuthors: coAuthor ? [{ name: "Claude", email: coAuthor }] : [],
  };
}

function pullRequest(changes: Partial<PullRequest> = {}): PullRequest {
  return {
    id: "PR",
    repoId: "R",
    number: 1,
    title: "",
    url: "",
    createdAt: "2026-06-01T00:00:00Z",
    updatedAt: "2026-06-03T00:00:00Z",
    closedAt: "2026-06-03T00:00:00Z",
    mergedAt: "2026-06-03T00:00:00Z",
    author: alice,
    assignees: [],
    labels: [],
    state: "MERGED",
    isDraft: false,
    baseBranch: "main",
    additions: 10,
    deletions: 5,
    changedFiles: 1,
    reviews: [],
    commits: [commit("alice@example.com")],
    ...changes,
  };
}

const classifier = createClassifier(defaultAiRules);

test.each([
  ["名前だけが AI と同じ人", commit("claude@example.com", "claude@example.com"), "human"],
  ["共同作成者のメール", commit("a@example.com", "NoReply@Anthropic.com"), "ai"],
  [
    "noreply 形式のログイン名",
    commit("198982749+Copilot@users.noreply.github.com", "a@example.com"),
    "ai",
  ],
  [
    "[bot] の付いたログイン名",
    commit("1+devin-ai-integration[bot]@users.noreply.github.com"),
    "ai",
  ],
  ["自動化 bot", commit("49699333+dependabot[bot]@users.noreply.github.com"), "automation"],
] as const)("コミットの判定: %s", (_, item, expected) => {
  expect(classifier.commit(item)).toBe(expected);
});

test("PR は、作成者かコミットのどれかが AI なら AI協業とする", () => {
  expect(classifier.pullRequest(pullRequest())).toBe("human");
  expect(
    classifier.pullRequest(pullRequest({ author: { login: "copilot-swe-agent", isBot: true } })),
  ).toBe("ai");
  const mixed = [commit("a@example.com"), commit("a@example.com", "noreply@anthropic.com")];
  expect(classifier.pullRequest(pullRequest({ commits: mixed }))).toBe("ai");
  expect(
    classifier.pullRequest(pullRequest({ author: { login: "dependabot", isBot: true } })),
  ).toBe("automation");
});

test("AI協業の割合を、件数、行数、コミット数で数える", () => {
  const items = [
    pullRequest({ commits: [commit("a@example.com"), commit("noreply@anthropic.com")] }),
    pullRequest({ additions: 40, deletions: 5 }),
  ];
  expect(countByWorker(items, classifier, "pullRequests")).toMatchObject({ ai: 1, human: 1 });
  expect(countByWorker(items, classifier, "commits")).toMatchObject({ ai: 1, human: 2 });
  expect(shareOf(countByWorker(items, classifier, "lines"), "ai")).toBe(0.25);
  expect(shareOf(countByWorker([], classifier, "lines"), "ai")).toBeNull();
});

test("担当者がいなければ作成者を担当者とみなす", () => {
  expect(assigneesOf(pullRequest())).toEqual(["alice"]);
  const pair = [alice, { login: "bob", isBot: false }];
  expect(assigneesOf(pullRequest({ assignees: pair }))).toEqual(["alice", "bob"]);
  expect(assigneesOf(pullRequest({ author: null }))).toEqual(["(不明)"]);
});

test("デプロイは、リポジトリごとの対象ブランチへのマージだけを数える", () => {
  const project = {
    id: "P",
    name: "",
    repoIds: ["R"],
    syncFrom: "2026-01-01",
    deployBranches: { R: "release" },
  };
  expect(isDeploy(pullRequest({ baseBranch: "release" }), project)).toBe(true);
  expect(isDeploy(pullRequest(), project)).toBe(false);
  expect(isDeploy(pullRequest({ baseBranch: "release", mergedAt: null }), project)).toBe(false);
});

test("リードタイムは、順番によらず最も早いコミットから測る", () => {
  const commits = [
    commit("a@example.com", undefined, "2026-06-02T00:00:00Z"),
    commit("a@example.com", undefined, "2026-06-01T12:00:00Z"),
  ];
  const item = pullRequest({ commits });
  expect(leadTimeHours(item)).toBe(36);
  expect(groupByLeadTime([item]).map((group) => group.length)).toEqual([0, 0, 1, 0, 0, 0]);
  expect(leadTimeHours(pullRequest({ commits: [] }))).toBeNull();
  const ahead = [commit("a@example.com", undefined, "2026-06-04T00:00:00Z")];
  expect(leadTimeHours(pullRequest({ commits: ahead }))).toBe(0);
});

test("分位数は値の間を補う", () => {
  expect(quantile([4, 1, 3, 2], 0.5)).toBe(2.5);
  expect(quantile([1, 2, 3, 4, 5], 0.75)).toBe(4);
  expect(quantile([], 0.5)).toBeNull();
});

const span = { from: "2026-06-01T00:00:00Z", to: "2026-07-01T00:00:00Z" };
const review = (login: string, state = "APPROVED", submittedAt: string | null = span.from) => ({
  id: login,
  state,
  submittedAt,
  author: { login, isBot: login === "coderabbitai" },
});

test("レビューは、レビュアーと担当者の組ごとに PR の件数で数える", () => {
  const bob = { login: "bob", isBot: false };
  const items = [
    // 同じ人の 2 回のレビューは 1 件
    pullRequest({ id: "1", reviews: [review("bob", "COMMENTED"), review("bob")] }),
    // 作成者の返信と、担当者自身のレビューは除く。担当者が 2 人ならそれぞれに数える
    pullRequest({
      id: "2",
      assignees: [bob, { login: "carol", isBot: false }],
      reviews: [review("alice"), review("bob"), review("dave")],
    }),
    // 未提出、期間の外、bot は数えない
    pullRequest({
      id: "3",
      reviews: [
        review("bob", "PENDING", null),
        review("bob", "APPROVED", span.to),
        review("coderabbitai"),
      ],
    }),
  ];
  const summary = summarizeReviews(items, span, { classifier, includeBots: false });
  const count = (reviewer: string, assignee: string) => summary.reviewed(reviewer, assignee).length;
  expect(summary.reviewers.map(({ name, items: list }) => [name, list.length])).toEqual([
    ["bob", 2],
    ["dave", 1],
  ]);
  expect(count("bob", "alice")).toBe(1);
  expect(count("bob", "bob")).toBe(0);
  expect(count("bob", "carol")).toBe(1);
  expect(count("dave", "bob")).toBe(1);
  expect(summary.pullRequests).toHaveLength(2);

  const all = summarizeReviews(items, span, { classifier, includeBots: true });
  expect(all.reviewed("coderabbitai", "alice")).toHaveLength(1);
  const onlyBob = { classifier, includeBots: false, assignee: "bob" };
  expect(summarizeReviews(items, span, onlyBob).assignees.map(({ name }) => name)).toEqual(["bob"]);
});
