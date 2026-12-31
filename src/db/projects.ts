import { oneYearBefore } from "@/domain/timestamp";
import { removeRepo } from "@/sync/engine";
import type { Repo, RetracelineDb } from "./schema";

export async function createProject(db: RetracelineDb, name: string): Promise<void> {
  await db.projects.add({
    id: crypto.randomUUID(),
    name,
    repoIds: [],
    syncFrom: oneYearBefore(new Date()),
    deployBranches: {},
  });
}

/**
 * リポジトリをプロジェクトに加える。取得したデータは、ほかのプロジェクトと共有する。
 * GitHub への確認を待つ間にプロジェクトが消えていたら、何も書かない
 */
export function addRepoToProject(db: RetracelineDb, projectId: string, repo: Repo) {
  return db.transaction("rw", db.projects, db.repos, async () => {
    if (!(await db.projects.get(projectId))) return;
    await db.repos.put(repo);
    await db.projects
      .where({ id: projectId })
      .filter((project) => !project.repoIds.includes(repo.id))
      .modify((project) => {
        project.repoIds.push(repo.id);
        project.deployBranches[repo.id] = repo.defaultBranch;
      });
  });
}

/** どのプロジェクトからも使われなくなったリポジトリは、データごと消す */
export async function removeUnusedRepos(db: RetracelineDb, repoIds: string[]) {
  const projects = await db.projects.toArray();
  const used = new Set(projects.flatMap((project) => project.repoIds));
  for (const id of repoIds) if (!used.has(id)) await removeRepo(db, id);
}

export function removeRepoFromProject(db: RetracelineDb, projectId: string, repoId: string) {
  return db.transaction("rw", db.tables, async () => {
    await db.projects.where({ id: projectId }).modify((project) => {
      project.repoIds = project.repoIds.filter((id) => id !== repoId);
      delete project.deployBranches[repoId];
    });
    await removeUnusedRepos(db, [repoId]);
  });
}

export function deleteProject(db: RetracelineDb, projectId: string) {
  return db.transaction("rw", db.tables, async () => {
    // 画面の内容は古いことがあるため、ほかのタブで加えたリポジトリも含めて読み直す
    const project = await db.projects.get(projectId);
    if (!project) return;
    await db.projects.delete(projectId);
    await removeUnusedRepos(db, project.repoIds);
  });
}

/** 保存したものをすべて消す。進行中の同期は、進捗が消えたことに気づいて何も書かずに終わる */
export function deleteAllData(db: RetracelineDb): Promise<void> {
  return db.transaction("rw", db.tables, async () => {
    for (const table of db.tables) await table.clear();
  });
}
