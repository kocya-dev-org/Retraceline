import type { Item, Kind, RetracelineDb, SyncJob, SyncState, Timestamp } from "@/db/schema";
import { toTimestamp } from "@/domain/timestamp";

// 仕様は spec/sync.md、モデルは formal/sync.qnt。動作を変えるときは一緒に直す

export type Page<T extends Item = Item> = {
  items: T[];
  endCursor: string | null;
  hasNextPage: boolean;
};

/**
 * GitHub 側で更新の反映順が前後しても取りこぼさないよう、差分の下限を基準時刻より前にずらす秒数。
 * 重なった分は同じ内容で上書きするだけになる。
 */
const OVERLAP_SECONDS = 60;

export function emptySyncState(repoId: string, kind: Kind): SyncState {
  return { repoId, kind, coveredFrom: null, mark: null, job: null, completedAt: null };
}

function before(time: Timestamp, seconds: number): Timestamp {
  return toTimestamp(new Date(Date.parse(time) - seconds * 1000));
}

/** SY-T03 途中の同期があれば続きから、なければ新しく始める。リポジトリがなければ null */
export function beginJob(
  db: RetracelineDb,
  repoId: string,
  kind: Kind,
  from: Timestamp,
  overlapSeconds = OVERLAP_SECONDS,
): Promise<SyncJob | null> {
  return db.transaction("rw", db.repos, db.syncStates, async () => {
    if (!(await db.repos.get(repoId))) return null;
    const state = (await db.syncStates.get([repoId, kind])) ?? emptySyncState(repoId, kind);
    if (state.job) return state.job;
    const extending = state.coveredFrom === null || from < state.coveredFrom;
    // 空のリポジトリを同期した後は mark がない。取得済みの範囲に抜けを作らないよう、その始まりから読む
    const since = state.mark === null ? state.coveredFrom : before(state.mark, overlapSeconds);
    const job: SyncJob = {
      id: crypto.randomUUID(),
      phase: "recent",
      from,
      lower: extending ? from : (since ?? from),
      newest: null,
      cursor: null,
    };
    await db.syncStates.put({ ...state, job });
    return job;
  });
}

/** SY-D03 保存する項目 */
function wantedItems<T extends Item>(job: SyncJob, items: T[]): T[] {
  return items.filter((item) =>
    job.phase === "recent" ? item.updatedAt >= job.lower : item.updatedAt < job.lower,
  );
}

/** SY-D04 ページを保存した後の同期の状態 */
function advance(state: SyncState, job: SyncJob, page: Page, wantedCount: number): SyncState {
  // open の段階で現れた項目を基準にすると、それより前に作られた項目を取りこぼす
  const newest = job.newest ?? (job.phase === "recent" ? (page.items[0]?.updatedAt ?? null) : null);
  const reachedEnd = !page.hasNextPage || wantedCount < page.items.length;
  if (!reachedEnd) return { ...state, job: { ...job, newest, cursor: page.endCursor } };
  // 初回だけ、取得範囲より古いオープン項目も読む。以後の変化は差分で拾える
  if (job.phase === "recent" && state.coveredFrom === null) {
    return { ...state, job: { ...job, newest, phase: "open", cursor: null } };
  }
  const coveredFrom =
    state.coveredFrom === null || job.from < state.coveredFrom ? job.from : state.coveredFrom;
  return {
    ...state,
    coveredFrom,
    mark: newest ?? state.mark,
    job: null,
    completedAt: toTimestamp(new Date()),
  };
}

/**
 * SY-T05 ページと進捗を 1 つのトランザクションで保存し、続きの同期を返す。完了したら "completed"。
 * 読み込み中に削除や取り直しがあれば、何も書かずに "discarded" を返す
 */
export function savePage(
  db: RetracelineDb,
  repoId: string,
  kind: Kind,
  jobId: string,
  page: Page,
): Promise<SyncJob | "completed" | "discarded"> {
  const table = db.table<Item, string>(kind);
  return db.transaction("rw", table, db.syncStates, async () => {
    const state = await db.syncStates.get([repoId, kind]);
    if (state?.job?.id !== jobId) return "discarded";
    const wanted = wantedItems(state.job, page.items);
    await table.bulkPut(wanted);
    const next = advance(state, state.job, page, wanted.length);
    await db.syncStates.put(next);
    return next.job ?? "completed";
  });
}

async function clearItems(db: RetracelineDb, repoId: string) {
  await db.issues.where({ repoId }).delete();
  await db.pullRequests.where({ repoId }).delete();
  await db.syncStates.where({ repoId }).delete();
}

/** SY-T07 リポジトリと、その項目、進捗を消す */
export function removeRepo(db: RetracelineDb, repoId: string): Promise<void> {
  return db.transaction("rw", db.repos, db.issues, db.pullRequests, db.syncStates, async () => {
    await db.repos.delete(repoId);
    await clearItems(db, repoId);
  });
}

/** SY-T09 項目と進捗を消し、次の同期で全件を取り直す */
export function resetRepo(db: RetracelineDb, repoId: string): Promise<void> {
  return db.transaction("rw", db.issues, db.pullRequests, db.syncStates, () =>
    clearItems(db, repoId),
  );
}
