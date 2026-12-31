import type { Page, Route } from "@playwright/test";

export type FakeItem = {
  number: number;
  updatedAt: string;
  open: boolean;
  /** 応答のうち、既定と変えたい項目 */
  fields?: Record<string, unknown>;
};
type FakeRepo = { pullRequests: FakeItem[]; issues: FakeItem[] };
type GraphQLRequest = { query: string; variables: Record<string, string | number | null> };

const actor = { __typename: "User", login: "alice" };
export const connection = (nodes: unknown[]) => ({
  pageInfo: { hasNextPage: false, endCursor: null },
  nodes,
});

function common(prefix: string, { number, updatedAt, open }: FakeItem) {
  return {
    id: `${prefix}_${number}`,
    number,
    title: `${prefix} ${number}`,
    url: `https://github.com/octo/app/issues/${number}`,
    state: open ? "OPEN" : "CLOSED",
    createdAt: "2024-01-01T00:00:00Z",
    updatedAt,
    closedAt: open ? null : updatedAt,
    author: actor,
    assignedActors: { nodes: [] },
    labels: { nodes: [] },
  };
}

const toPullRequest = (item: FakeItem) => ({
  ...common("PR", item),
  isDraft: false,
  baseRefName: "main",
  mergedAt: null,
  additions: 1,
  deletions: 1,
  changedFiles: 1,
  reviews: connection([]),
  commits: connection([]),
  ...item.fields,
});

const toIssue = (item: FakeItem) => ({
  ...common("ISSUE", item),
  stateReason: null,
  timelineItems: connection([]),
  ...item.fields,
});

/**
 * GitHub GraphQL API の代わり。octo/app だけがあり、1 ページを pageSize 件で返す。
 * hold に関数を入れると、PAT の確認と一覧の応答をその完了まで止める
 */
export class FakeGitHub {
  readonly repo: FakeRepo = { pullRequests: [], issues: [] };
  readonly listRequests: { kind: keyof FakeRepo; after: string | number | null }[] = [];
  pageSize = 2;
  validToken = "good-token";
  hold: (() => Promise<void>) | null = null;

  async install(page: Page) {
    await page.context().route("https://api.github.com/graphql", (route) => this.respond(route));
  }

  private async respond(route: Route) {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.headers()["authorization"] !== `Bearer ${this.validToken}`) {
      return route.fulfill({ status: 401, headers, json: { message: "Bad credentials" } });
    }
    const { query, variables }: GraphQLRequest = request.postDataJSON();
    if (query.includes("viewer")) {
      await this.hold?.();
      return route.fulfill({ headers, json: { data: { viewer: { login: "alice" } } } });
    }
    if (query.includes("repository(")) {
      const found = variables["owner"] === "octo" && variables["name"] === "app";
      const repository = {
        id: "R_app",
        name: "app",
        owner: { login: "octo" },
        defaultBranchRef: { name: "main" },
      };
      return route.fulfill({
        headers,
        json: found
          ? { data: { repository } }
          : { data: { repository: null }, errors: [{ type: "NOT_FOUND", message: "not found" }] },
      });
    }

    const kind = query.includes("pullRequests(") ? "pullRequests" : "issues";
    const after = variables["after"] ?? null;
    this.listRequests.push({ kind, after });
    await this.hold?.();
    const recent = query.includes("DESC");
    const items = this.repo[kind]
      .filter((item) => recent || item.open)
      .toSorted((a, b) => a.updatedAt.localeCompare(b.updatedAt) * (recent ? -1 : 1));
    const start = after === null ? 0 : items.findIndex((item) => item.updatedAt === after) + 1;
    const nodes = items.slice(start, start + this.pageSize);
    return route.fulfill({
      headers,
      json: {
        data: {
          node: {
            items: {
              pageInfo: {
                hasNextPage: start + nodes.length < items.length,
                endCursor: nodes.at(-1)?.updatedAt ?? null,
              },
              nodes: kind === "pullRequests" ? nodes.map(toPullRequest) : nodes.map(toIssue),
            },
          },
          rateLimit: { remaining: 4000, resetAt: "2026-06-15T04:00:00Z" },
        },
      },
    });
  }
}
