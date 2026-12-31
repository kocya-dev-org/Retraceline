import { oneYearBefore } from "@/domain/timestamp";
import { removeRepo } from "@/sync/engine";
import type { Project, Repo, RetracelineDb } from "./schema";

export async function createProject(db: RetracelineDb, name: string): Promise<void> {
  await db.projects.add({
    id: crypto.randomUUID(),
    name,
    repoIds: [],
    syncFrom: oneYearBefore(new Date()),
    deployBranches: {},
  });
}

/** リポジトリをプロジェクトに加える。取得したデータは、ほかのプロジェクトと共有する */
export function addRepoToProject(db: RetracelineDb, projectId: string, repo: Repo) {
  return db.transaction("rw", db.projects, db.repos, async () => {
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
async function removeUnusedRepos(db: RetracelineDb, repoIds: string[]) {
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

export function deleteProject(db: RetracelineDb, project: Project) {
  return db.transaction("rw", db.tables, async () => {
    await db.projects.delete(project.id);
    await removeUnusedRepos(db, project.repoIds);
  });
}

/** 保存したものをすべて消す。進行中の同期は、進捗が消えたことに気づいて何も書かずに終わる */
export function deleteAllData(db: RetracelineDb): Promise<void> {
  return db.transaction("rw", db.tables, async () => {
    for (const table of db.tables) await table.clear();
  });
}
