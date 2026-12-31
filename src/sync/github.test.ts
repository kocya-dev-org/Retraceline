import { schema } from "@octokit/graphql-schema";
import { buildSchema, parse, validate } from "graphql";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { SyncJob } from "@/db/schema";
import { fetchPage, fetchRepo, GitHubError, queries, repoQuery, viewerQuery } from "./github";

const job: SyncJob = {
  id: "job",
  phase: "recent",
  from: "2026-01-01T00:00:00Z",
  lower: "2026-01-01T00:00:00Z",
  newest: null,
  cursor: "c0",
};
const options = { token: "t" };
const pageInfo = { hasNextPage: false, endCursor: null };
const actor = { __typename: "User", login: "alice" };

const pullRequest = {
  id: "PR_1",
  number: 1,
  title: "変更",
  url: "https://github.com/o/r/pull/1",
  state: "MERGED",
  createdAt: "2026-01-02T00:00:00Z",
  updatedAt: "2026-01-03T00:00:00Z",
  closedAt: "2026-01-03T00:00:00Z",
  mergedAt: "2026-01-03T00:00:00Z",
  author: { __typename: "Bot", login: "copilot-swe-agent" },
  assignedActors: { nodes: [actor] },
  labels: { nodes: [{ name: "bug", color: "ff0000" }] },
  isDraft: false,
  baseRefName: "main",
  additions: 10,
  deletions: 2,
  changedFiles: 3,
  reviews: {
    pageInfo,
    nodes: [{ id: "R_1", state: "APPROVED", submittedAt: "2026-01-02T12:00:00Z", author: actor }],
  },
  commits: { pageInfo: { hasNextPage: true, endCursor: "k1" }, nodes: [commit("a")] },
};

function commit(oid: string) {
  return {
    commit: {
      oid,
      authoredDate: "2026-01-01T09:00:00Z",
      message: "x\n\nCo-Authored-By: Claude <noreply@anthropic.com>",
      author: { name: "Alice", email: "a@example.com", user: null },
    },
  };
}

function json(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data), init);
}

const fetchMock = vi.fn<typeof fetch>();
const sent = (call: number) => {
  const body = fetchMock.mock.calls[call]?.[1]?.body;
  if (typeof body !== "string") throw new Error(`${call} 回目の通信がありません`);
  return JSON.parse(body);
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

test("問い合わせは GitHub のスキーマに合っている", () => {
  const github = buildSchema(schema.idl, { assumeValid: true });
  for (const query of [...queries, repoQuery, viewerQuery]) {
    expect(validate(github, parse(query)), query).toEqual([]);
  }
});

test("PR を保存する形に直し、100 件を超えるコミットの続きも読む", async () => {
  fetchMock
    .mockResolvedValueOnce(json({ data: { node: { items: { pageInfo, nodes: [pullRequest] } } } }))
    .mockResolvedValueOnce(json({ data: { node: { items: { pageInfo, nodes: [commit("b")] } } } }));
  const page = await fetchPage("repo", "pullRequests", job, options);
  expect(sent(0).variables).toEqual({ id: "repo", first: 25, after: "c0" });
  expect(sent(1).variables).toEqual({ id: "PR_1", after: "k1" });
  expect(page.hasNextPage).toBe(false);
  expect(page.items).toMatchObject([
    {
      id: "PR_1",
      repoId: "repo",
      baseBranch: "main",
      author: { login: "copilot-swe-agent", isBot: true },
      assignees: [{ login: "alice", isBot: false }],
      commits: [
        { oid: "a", coAuthors: [{ name: "Claude", email: "noreply@anthropic.com" }] },
        { oid: "b", author: { email: "a@example.com", login: null } },
      ],
    },
  ]);
});

test("時間切れのときは、1 回の件数を減らして読み直す", async () => {
  fetchMock
    .mockResolvedValueOnce(new Response("", { status: 502 }))
    .mockResolvedValueOnce(json({ data: { node: { items: { pageInfo, nodes: [] } } } }));
  const page = fetchPage("repo", "pullRequests", job, options);
  await vi.runAllTimersAsync();
  await expect(page).resolves.toMatchObject({ items: [] });
  expect(sent(1).variables.first).toBe(12);
});

test("利用上限に達したら、回復する時刻まで待って続ける", async () => {
  vi.setSystemTime("2026-01-05T00:00:00Z");
  const reset = Date.parse("2026-01-05T00:10:00Z");
  fetchMock
    .mockResolvedValueOnce(
      json(
        { errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] },
        { headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset / 1000) } },
      ),
    )
    .mockResolvedValueOnce(json({ data: { node: { items: { pageInfo, nodes: [] } } } }));
  const onWait = vi.fn<(until: Date) => void>();
  const page = fetchPage("repo", "issues", job, { ...options, onWait });
  await vi.advanceTimersByTimeAsync(9 * 60_000);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(60_000);
  await page;
  expect(onWait).toHaveBeenCalledWith(new Date(reset));
});

test.each([
  ["unauthorized", json({ message: "Bad credentials" }, { status: 401 })],
  ["forbidden", json({ message: "Resource not accessible" }, { status: 403 })],
  ["notFound", json({ data: null, errors: [{ type: "NOT_FOUND", message: "no" }] })],
])("%s のエラーは、待たずに伝える", async (code, response) => {
  fetchMock.mockResolvedValueOnce(response);
  const error = await fetchRepo("o", "r", options).catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(GitHubError);
  expect(error).toMatchObject({ code });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
