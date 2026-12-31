import { removeUnusedRepos } from "./projects";
import type { AiRule, Project, Repo, RetracelineDb } from "./schema";
import { saveAiRules } from "./settings";

/** 書き出すファイルの内容。PAT と、GitHub から取得したデータは含まない */
export type Backup = {
  app: "retraceline";
  version: 1;
  projects: Project[];
  repos: Repo[];
  /** 既定のまま変えていなければ null */
  aiRules: AiRule[] | null;
};

export function exportSettings(db: RetracelineDb): Promise<Backup> {
  return db.transaction("r", db.projects, db.repos, db.settings, async () => ({
    app: "retraceline",
    version: 1,
    projects: await db.projects.toArray(),
    repos: await db.repos.toArray(),
    aiRules: (await db.settings.get("aiRules"))?.value ?? null,
  }));
}

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value !== "";
const isDay = (value: unknown): value is string =>
  isText(value) && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

function fail(): never {
  throw new Error("Retraceline の設定ファイルとして読み込めません。内容が壊れています。");
}

function listOf<T>(value: unknown, parse: (fields: Fields) => T): T[] {
  if (!Array.isArray(value)) return fail();
  return value.map((entry: unknown) => (isObject(entry) ? parse(entry) : fail()));
}

function parseRepo({ id, owner, name, defaultBranch }: Fields): Repo {
  if (!isText(id) || !isText(owner) || !isText(name) || !isText(defaultBranch)) return fail();
  return { id, owner, name, defaultBranch };
}

function parseRule({ tool, value }: Fields): AiRule {
  return isText(tool) && isText(value) ? { tool, value } : fail();
}

function parseProject(fields: Fields, repos: ReadonlyMap<string, Repo>): Project {
  const { id, name, syncFrom, repoIds, deployBranches } = fields;
  if (!isText(id) || !isText(name) || !isDay(syncFrom) || !isObject(deployBranches)) return fail();
  if (!Array.isArray(repoIds)) return fail();
  const branches = [...new Set<unknown>(repoIds)].map((repoId): [string, string] => {
    const repo = isText(repoId) ? repos.get(repoId) : undefined;
    if (!repo) return fail();
    const branch = deployBranches[repo.id];
    return [repo.id, isText(branch) ? branch : repo.defaultBranch];
  });
  return {
    id,
    name,
    syncFrom,
    repoIds: branches.map(([repoId]) => repoId),
    deployBranches: Object.fromEntries(branches),
  };
}

/** ファイルの内容を確かめて読む。知らない項目は捨てる */
export function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return fail();
  }
  if (!isObject(data) || data["app"] !== "retraceline") {
    throw new Error("Retraceline から書き出した設定ファイルではありません。");
  }
  if (data["version"] !== 1) {
    throw new Error(
      "対応していない版の設定ファイルです。画面を再読み込みして、もう一度お試しください。",
    );
  }
  const repos = listOf(data["repos"], parseRepo);
  const byId = new Map(repos.map((repo) => [repo.id, repo]));
  return {
    app: "retraceline",
    version: 1,
    projects: listOf(data["projects"], (fields) => parseProject(fields, byId)),
    repos,
    aiRules: data["aiRules"] === null ? null : listOf(data["aiRules"], parseRule),
  };
}

/**
 * 設定を読み込む。同じプロジェクトは置き換え、ほかのプロジェクトは残す。
 * 置き換えで使われなくなったリポジトリは、画面から外したときと同じくデータごと消す
 */
export function importSettings(db: RetracelineDb, backup: Backup): Promise<void> {
  return db.transaction("rw", db.tables, async () => {
    const replaced = await db.projects.bulkGet(backup.projects.map(({ id }) => id));
    await db.projects.bulkPut(backup.projects);
    const used = new Set(backup.projects.flatMap(({ repoIds }) => repoIds));
    for (const repo of backup.repos) {
      // 登録済みなら、手元の名前のほうが新しいことがあるため上書きしない
      if (used.has(repo.id) && !(await db.repos.get(repo.id))) await db.repos.add(repo);
    }
    await removeUnusedRepos(
      db,
      replaced.flatMap((project) => project?.repoIds ?? []),
    );
    if (backup.aiRules) await saveAiRules(db, backup.aiRules);
  });
}
