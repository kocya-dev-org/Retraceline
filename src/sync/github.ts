import type {
  Actor,
  Commit,
  Issue,
  IssueEvent,
  Item,
  Kind,
  PullRequest,
  Repo,
  Review,
  SyncJob,
} from "@/db/schema";
import { parseCoAuthors } from "@/domain/co-authors";
import type { Page } from "./engine";

const ENDPOINT = "https://api.github.com/graphql";
const MAX_ATTEMPTS = 6;
/** 残りがこれを下回ったら、上限が回復するまで待つ */
const MIN_REMAINING = 50;
const PAGE_SIZE: Record<Kind, number> = { pullRequests: 25, issues: 100 };

export type GitHubErrorCode =
  | "unauthorized"
  | "forbidden"
  | "notFound"
  | "rateLimited"
  | "timeout"
  | "failed";

export class GitHubError extends Error {
  override name = "GitHubError";
  constructor(
    readonly code: GitHubErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export type RequestOptions = {
  token: string;
  signal?: AbortSignal | undefined;
  /** 上限の回復を待つとき、再開する時刻を知らせる */
  onWait?: ((until: Date) => void) | undefined;
};

type RateLimit = { remaining: number; resetAt: string };
type GraphQLResponse<T> = {
  data?: (T & { rateLimit?: RateLimit | null }) | null;
  errors?: { type?: string; message: string }[];
};

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function waitUntil(time: number, { signal, onWait }: RequestOptions) {
  const ms = Math.max(time - Date.now(), 1000);
  onWait?.(new Date(Date.now() + ms));
  await sleep(ms, signal);
}

/** 上限に達した応答から、待つべき時刻を決める */
function retryTime(headers: Headers, attempt: number): number {
  // Retry-After は CORS で公開されず読めないことがある
  const retryAfter = Number(headers.get("retry-after"));
  if (retryAfter > 0) return Date.now() + retryAfter * 1000;
  const reset = Number(headers.get("x-ratelimit-reset"));
  if (headers.get("x-ratelimit-remaining") === "0" && reset > 0) return reset * 1000;
  return Date.now() + 60_000 * 2 ** attempt;
}

async function request<T>(
  query: string,
  variables: Record<string, unknown>,
  options: RequestOptions,
): Promise<T> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let response: Response;
    try {
      response = await fetch(ENDPOINT, {
        method: "POST",
        headers: { authorization: `Bearer ${options.token}`, "content-type": "application/json" },
        body: JSON.stringify({ query, variables }),
        signal: options.signal ?? null,
      });
    } catch (error) {
      options.signal?.throwIfAborted();
      if (attempt === 2) {
        throw new GitHubError("failed", "GitHub に接続できません。通信環境を確認してください。");
      }
      if (!(error instanceof TypeError)) throw error;
      await sleep(1000 * 2 ** attempt, options.signal);
      continue;
    }

    if (response.status === 401) {
      throw new GitHubError("unauthorized", "PAT が無効か、有効期限が切れています。");
    }
    if (response.status === 502 || response.status === 504) {
      throw new GitHubError(
        "timeout",
        "GitHub の応答が時間切れになりました。時間をおいて試してください。",
      );
    }

    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 形は問い合わせとスキーマで決まる
    const body = (await response.json().catch(() => null)) as GraphQLResponse<T> | null;
    const errorType = body?.errors?.[0]?.type;
    const message = body?.errors?.[0]?.message ?? "";
    const limited =
      response.status === 429 ||
      errorType === "RATE_LIMITED" ||
      (response.status === 403 &&
        (response.headers.get("x-ratelimit-remaining") === "0" ||
          JSON.stringify(body).includes("rate limit")));
    if (limited) {
      await waitUntil(retryTime(response.headers, attempt), options);
      continue;
    }
    if (response.status === 403 || errorType === "FORBIDDEN") {
      throw new GitHubError("forbidden", "PAT の権限が足りないか、組織の承認が済んでいません。");
    }
    if (errorType === "NOT_FOUND") {
      throw new GitHubError(
        "notFound",
        "リポジトリが見つかりません。名前と、PAT の対象に含まれているかを確認してください。",
      );
    }
    if (!response.ok || body?.errors || !body?.data) {
      throw new GitHubError(
        "failed",
        `GitHub がエラーを返しました(${message || response.status})。`,
      );
    }
    const { rateLimit } = body.data;
    if (rateLimit && rateLimit.remaining < MIN_REMAINING) {
      await waitUntil(Date.parse(rateLimit.resetAt), options);
    }
    return body.data;
  }
  throw new GitHubError(
    "rateLimited",
    "GitHub の利用上限に達しました。時間をおいて再開してください。",
  );
}

const PAGE_INFO = "pageInfo { hasNextPage endCursor }";
const ACTOR = "{ __typename login }";
// 担当者は 10 人、ラベルは 100 個が GitHub の上限なので、続きを読む必要はない
const COMMON_FIELDS = `
  id number title url state createdAt updatedAt closedAt
  author ${ACTOR}
  assignedActors(first: 10) { nodes { __typename ... on User { login } ... on Bot { login } } }
  labels(first: 100) { nodes { name color } }`;
const REVIEWS = `{ ${PAGE_INFO} nodes { id state submittedAt author ${ACTOR} } }`;
const COMMITS = `{ ${PAGE_INFO}
  nodes { commit { oid authoredDate message author { name email user { login } } } } }`;
const EVENTS = `{ ${PAGE_INFO} nodes {
  __typename
  ... on LabeledEvent { createdAt label { name } }
  ... on UnlabeledEvent { createdAt label { name } }
  ... on ClosedEvent { createdAt }
  ... on ReopenedEvent { createdAt } } }`;
const EVENT_TYPES = "itemTypes: [LABELED_EVENT, UNLABELED_EVENT, CLOSED_EVENT, REOPENED_EVENT]";

function listQuery(kind: Kind, phase: SyncJob["phase"]): string {
  const args = phase === "recent" ? "direction: DESC}" : "direction: ASC}, states: [OPEN]";
  const fields =
    kind === "pullRequests"
      ? `isDraft baseRefName mergedAt additions deletions changedFiles
         reviews(first: 50) ${REVIEWS} commits(first: 100) ${COMMITS}`
      : `stateReason timelineItems(first: 50, ${EVENT_TYPES}) ${EVENTS}`;
  return `query List($id: ID!, $first: Int!, $after: String) {
    node(id: $id) { ... on Repository {
      items: ${kind}(first: $first, after: $after, orderBy: {field: UPDATED_AT, ${args}) {
        ${PAGE_INFO} nodes { ${COMMON_FIELDS} ${fields} } } } }
    rateLimit { remaining resetAt }
  }`;
}

/** 1 回で取り切れなかった、PR や Issue の内側の一覧の続き */
const restQueries = {
  reviews: `... on PullRequest { items: reviews(first: 100, after: $after) ${REVIEWS} }`,
  commits: `... on PullRequest { items: commits(first: 100, after: $after) ${COMMITS} }`,
  events: `... on Issue { items: timelineItems(first: 100, after: $after, ${EVENT_TYPES}) ${EVENTS} }`,
};

/** 検査のために公開する。GitHub のスキーマに合うかを github.test.ts で確かめる */
export const queries = [
  listQuery("pullRequests", "recent"),
  listQuery("pullRequests", "open"),
  listQuery("issues", "recent"),
  listQuery("issues", "open"),
  ...Object.values(restQueries).map(restQuery),
];

function restQuery(selection: string): string {
  return `query Rest($id: ID!, $after: String) {
    node(id: $id) { ${selection} } rateLimit { remaining resetAt } }`;
}

type Connection<T> = {
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
  nodes: T[];
};
type RawActor = { __typename: string; login?: string } | null;
type RawCommon = {
  id: string;
  number: number;
  title: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  author: RawActor;
  assignedActors: { nodes: RawActor[] };
  labels: { nodes: { name: string; color: string }[] } | null;
};
type RawReview = { id: string; state: string; submittedAt: string | null; author: RawActor };
type RawCommit = {
  commit: {
    oid: string;
    authoredDate: string;
    message: string;
    author: { name: string | null; email: string | null; user: { login: string } | null } | null;
  };
};
type RawEvent = { __typename: string; createdAt: string; label?: { name: string } };
type RawPullRequest = RawCommon & {
  state: PullRequest["state"];
  isDraft: boolean;
  baseRefName: string;
  mergedAt: string | null;
  additions: number;
  deletions: number;
  changedFiles: number;
  reviews: Connection<RawReview>;
  commits: Connection<RawCommit>;
};
type RawIssue = RawCommon & {
  state: Issue["state"];
  stateReason: string | null;
  timelineItems: Connection<RawEvent>;
};

function toActor(raw: RawActor): Actor | null {
  return raw?.login ? { login: raw.login, isBot: raw.__typename === "Bot" } : null;
}

function toCommon(raw: RawCommon, repoId: string) {
  return {
    id: raw.id,
    repoId,
    number: raw.number,
    title: raw.title,
    url: raw.url,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    closedAt: raw.closedAt,
    author: toActor(raw.author),
    assignees: raw.assignedActors.nodes.map(toActor).filter((actor) => actor !== null),
    labels: raw.labels?.nodes ?? [],
  };
}

function toReview(raw: RawReview): Review {
  return { ...raw, author: toActor(raw.author) };
}

function toCommit({ commit }: RawCommit): Commit {
  return {
    oid: commit.oid,
    authoredAt: commit.authoredDate,
    author: {
      name: commit.author?.name ?? "",
      email: commit.author?.email ?? "",
      login: commit.author?.user?.login ?? null,
    },
    coAuthors: parseCoAuthors(commit.message),
  };
}

const eventTypes: Record<string, IssueEvent["type"]> = {
  LabeledEvent: "labeled",
  UnlabeledEvent: "unlabeled",
  ClosedEvent: "closed",
  ReopenedEvent: "reopened",
};

function toEvent(raw: RawEvent): IssueEvent {
  const type = eventTypes[raw.__typename];
  if (!type) throw new Error(`想定外のイベントです: ${raw.__typename}`);
  return type === "labeled" || type === "unlabeled"
    ? { type, at: raw.createdAt, label: raw.label?.name ?? "" }
    : { type, at: raw.createdAt };
}

async function allNodes<T>(
  id: string,
  first: Connection<T>,
  selection: string,
  options: RequestOptions,
): Promise<T[]> {
  const nodes = [...first.nodes];
  let { pageInfo } = first;
  while (pageInfo.hasNextPage) {
    const data = await request<{ node: { items: Connection<T> } }>(
      restQuery(selection),
      { id, after: pageInfo.endCursor },
      options,
    );
    nodes.push(...data.node.items.nodes);
    ({ pageInfo } = data.node.items);
  }
  return nodes;
}

async function toPullRequest(
  raw: RawPullRequest,
  repoId: string,
  options: RequestOptions,
): Promise<PullRequest> {
  const reviews = await allNodes(raw.id, raw.reviews, restQueries.reviews, options);
  const commits = await allNodes(raw.id, raw.commits, restQueries.commits, options);
  return {
    ...toCommon(raw, repoId),
    state: raw.state,
    isDraft: raw.isDraft,
    baseBranch: raw.baseRefName,
    mergedAt: raw.mergedAt,
    additions: raw.additions,
    deletions: raw.deletions,
    changedFiles: raw.changedFiles,
    reviews: reviews.map(toReview),
    commits: commits.map(toCommit),
  };
}

async function toIssue(raw: RawIssue, repoId: string, options: RequestOptions): Promise<Issue> {
  const events = await allNodes(raw.id, raw.timelineItems, restQueries.events, options);
  return {
    ...toCommon(raw, repoId),
    state: raw.state,
    stateReason: raw.stateReason,
    events: events.map(toEvent),
  };
}

/** SY-T04 同期の続きの 1 ページを読む */
export async function fetchPage(
  repoId: string,
  kind: Kind,
  job: SyncJob,
  options: RequestOptions,
): Promise<Page> {
  let first = PAGE_SIZE[kind];
  for (;;) {
    try {
      const data = await request<{
        node: { items?: Connection<RawPullRequest | RawIssue> } | null;
      }>(listQuery(kind, job.phase), { id: repoId, first, after: job.cursor }, options);
      if (!data.node?.items) {
        throw new GitHubError("notFound", "リポジトリが見つかりません。");
      }
      const { nodes, pageInfo } = data.node.items;
      const items: Item[] = [];
      for (const raw of nodes) {
        items.push(
          "reviews" in raw
            ? await toPullRequest(raw, repoId, options)
            : await toIssue(raw, repoId, options),
        );
      }
      return { items, ...pageInfo };
    } catch (error) {
      // 時間切れなら、1 回の件数を減らして試し直す
      const retryable = error instanceof GitHubError && error.code === "timeout" && first > 1;
      if (!retryable) throw error;
      first = Math.floor(first / 2);
      await sleep(1000, options.signal);
    }
  }
}

export const repoQuery = `query Repo($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    id name owner { login } defaultBranchRef { name } } }`;

export async function fetchRepo(
  owner: string,
  name: string,
  options: RequestOptions,
): Promise<Repo> {
  const { repository } = await request<{
    repository: {
      id: string;
      name: string;
      owner: { login: string };
      defaultBranchRef: { name: string } | null;
    };
  }>(repoQuery, { owner, name }, options);
  return {
    id: repository.id,
    owner: repository.owner.login,
    name: repository.name,
    defaultBranch: repository.defaultBranchRef?.name ?? "main",
  };
}

export const viewerQuery = "query Viewer { viewer { login } }";

/** PAT が使えるかを確かめ、持ち主のログイン名を返す */
export async function fetchViewer(options: RequestOptions): Promise<string> {
  const { viewer } = await request<{ viewer: { login: string } }>(viewerQuery, {}, options);
  return viewer.login;
}
