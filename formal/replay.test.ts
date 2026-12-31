import "fake-indexeddb/auto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { type PullRequest, RetracelineDb, type SyncJob } from "@/db/schema";
import { beginJob, type Page, removeRepo, resetRepo, savePage } from "@/sync/engine";

// モデル(sync.qnt)が作った手順を実装で動かし、1 手ごとに状態を比べる。
// 1 ページを 1 件にして、モデルと同じ細かさで進める

const REPO = "repo";
const KIND = "pullRequests";
const NONE = 0;
const INF = 99;

type ModelItem = { at: number; ver: number; open: boolean };
type ModelJob = {
  id: number;
  phase: "none" | SyncJob["phase"];
  from: number;
  lower: number;
  newest: number;
  cursor: number;
};
type ModelState = {
  action: string;
  picks: { tab?: number; from?: number };
  gh: Map<number, ModelItem>;
  saved: Map<number, number>;
  st: { present: boolean; covered: number; mark: number; job: ModelJob };
  tabs: Map<number, { phase: "idle" | "ready" | "fetched"; job: ModelJob }>;
};

/** ITF 形式の値を、普通の値に直す */
function decode(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decode);
  if (typeof value !== "object" || value === null) return value;
  if ("#bigint" in value) return Number(value["#bigint"]);
  if ("#map" in value && Array.isArray(value["#map"])) {
    return new Map(value["#map"].map(([key, item]) => [decode(key), decode(item)]));
  }
  if ("tag" in value && "value" in value) {
    return value.tag === "Some" ? decode(value.value) : undefined;
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decode(item)]));
}

function readTrace(path: string): ModelState[] {
  const { states } = JSON.parse(readFileSync(path, "utf8")) as { states: object[] };
  return states.map((state) => {
    const entries = Object.entries(state).map(([key, value]) => [
      key
        .replace(/^mbt::actionTaken$/, "action")
        .replace(/^mbt::nondetPicks$/, "picks")
        .replace(/^.*::/, ""),
      decode(value),
    ]);
    return Object.fromEntries(entries) as ModelState;
  });
}

const time = (at: number) => `2026-01-01T00:00:${String(at).padStart(2, "0")}Z`;
const timeOrNull = (at: number, none: number) => (at === none ? null : time(at));

/** GitHub の代わり。更新時刻と番号の順に、カーソルの次の 1 件を返す */
function pageOf(gh: ModelState["gh"], job: SyncJob): Page {
  const recent = job.phase === "recent";
  const cursor = job.cursor === null ? null : Number(job.cursor);
  const rest = [...gh]
    .map(([id, item]) => ({ ...item, id, key: item.at * 10 + id }))
    .filter((item) => item.ver > 0 && (recent || item.open))
    .toSorted((a, b) => (recent ? b.key - a.key : a.key - b.key))
    .filter((item) => cursor === null || (recent ? item.key < cursor : item.key > cursor));
  const [first] = rest;
  if (!first) return { items: [], endCursor: null, hasNextPage: false };
  const item: PullRequest = {
    id: String(first.id),
    repoId: REPO,
    number: first.id,
    title: String(first.ver),
    url: "",
    createdAt: time(0),
    updatedAt: time(first.at),
    closedAt: first.open ? null : time(first.at),
    author: null,
    assignees: [],
    labels: [],
    state: first.open ? "OPEN" : "CLOSED",
    isDraft: false,
    baseBranch: "main",
    mergedAt: null,
    additions: 0,
    deletions: 0,
    changedFiles: 0,
    reviews: [],
    commits: [],
  };
  return { items: [item], endCursor: String(first.key), hasNextPage: rest.length > 1 };
}

function expectedJob(job: ModelJob) {
  if (job.phase === "none") return null;
  return {
    phase: job.phase,
    from: time(job.from),
    lower: time(job.lower),
    newest: timeOrNull(job.newest, NONE),
    cursor: job.cursor === INF || job.cursor === 0 ? null : String(job.cursor),
  };
}

function withoutId(job: SyncJob | null) {
  if (!job) return null;
  const { id: _, ...rest } = job;
  return rest;
}

async function replay(states: ModelState[], db: RetracelineDb) {
  const repo = { id: REPO, owner: "o", name: "n", defaultBranch: "main" };
  await db.repos.add(repo);
  const tabs = new Map<number, { job: SyncJob; page: Page | null }>();

  for (const [step, state] of states.entries()) {
    const { action, picks } = state;
    const tab = picks.tab ?? 0;
    const running = tabs.get(tab);
    if (action === "begin") {
      const job = await beginJob(db, REPO, KIND, time(picks.from ?? 0), 0);
      if (job) tabs.set(tab, { job, page: null });
    } else if (action === "fetch" && running) {
      running.page = pageOf(state.gh, running.job);
    } else if (action === "save" && running?.page) {
      const job = await savePage(db, REPO, KIND, running.job.id, running.page);
      if (typeof job === "object") tabs.set(tab, { job, page: null });
      else tabs.delete(tab);
    } else if (action === "stop") tabs.delete(tab);
    else if (action === "remove") await removeRepo(db, REPO);
    else if (action === "add") await db.repos.add(repo);
    else if (action === "reset") await resetRepo(db, REPO);
    else expect(["init", "tick", "update"], `${step} 手目`).toContain(action);

    const at = `${step} 手目 ${action}`;
    const items = await db.pullRequests.toArray();
    expect(new Map(items.map((item) => [item.number, Number(item.title)])), at).toEqual(
      new Map([...state.saved].filter(([, version]) => version !== NONE)),
    );
    const actual = await db.syncStates.get([REPO, KIND]);
    expect(await db.repos.count(), at).toBe(state.st.present ? 1 : 0);
    expect(actual?.coveredFrom ?? null, at).toBe(timeOrNull(state.st.covered, INF));
    expect(actual?.mark ?? null, at).toBe(timeOrNull(state.st.mark, NONE));
    expect(withoutId(actual?.job ?? null), at).toEqual(expectedJob(state.st.job));
    for (const [id, expected] of state.tabs) {
      const current = tabs.get(id);
      const phase = current ? (current.page ? "fetched" : "ready") : "idle";
      expect(phase, `${at} タブ ${id}`).toBe(expected.phase);
      expect(withoutId(current?.job ?? null), `${at} タブ ${id}`).toEqual(
        expectedJob(expected.job),
      );
    }
  }
}

const directory = fileURLToPath(new URL("traces/", import.meta.url));

test.each(readdirSync(directory).toSorted())("%s", async (file) => {
  const db = new RetracelineDb(file);
  try {
    await replay(readTrace(directory + file), db);
  } finally {
    await db.delete();
  }
});
