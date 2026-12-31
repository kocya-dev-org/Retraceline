import "fake-indexeddb/auto";
import { Dexie } from "dexie";
import { afterEach, beforeEach, expect, test } from "vitest";
import { addRepoToProject, createProject, deleteProject } from "./projects";
import { type Repo, RetracelineDb } from "./schema";

const repo: Repo = { id: "R_1", owner: "o", name: "n", defaultBranch: "main" };
let db: RetracelineDb;
let projectId: string;

beforeEach(async () => {
  db = new RetracelineDb(crypto.randomUUID());
  await createProject(db, "アプリ");
  projectId = (await db.projects.toCollection().first())?.id ?? "";
});
afterEach(() => db.delete());

test("確認を待つ間にプロジェクトが消えたら、リポジトリを残さない", async () => {
  await deleteProject(db, projectId);
  await addRepoToProject(db, projectId, repo);
  expect(await db.repos.count()).toBe(0);
});

test("プロジェクトを消すと、ほかで使っていないリポジトリだけが消える", async () => {
  await createProject(db, "別のアプリ");
  const other = (await db.projects.toArray()).find(({ id }) => id !== projectId)?.id ?? "";
  await addRepoToProject(db, projectId, repo);
  await addRepoToProject(db, projectId, { ...repo, id: "R_2", name: "shared" });
  await addRepoToProject(db, other, { ...repo, id: "R_2", name: "shared" });
  await deleteProject(db, projectId);
  expect(await db.repos.toCollection().primaryKeys()).toEqual(["R_2"]);
});

test("同じ名前で作り直された別のリポジトリも登録できる", async () => {
  await addRepoToProject(db, projectId, repo);
  await addRepoToProject(db, projectId, { ...repo, id: "R_new" });
  expect((await db.projects.get(projectId))?.repoIds).toEqual(["R_1", "R_new"]);
});

test("公開済みの版で保存したリポジトリを、更新後も引き継ぐ", async () => {
  const name = crypto.randomUUID();
  const old = new Dexie(name);
  old.version(1).stores({ repos: "id, &[owner+name]" });
  await old.table("repos").add(repo);
  old.close();
  const upgraded = new RetracelineDb(name);
  await upgraded.repos.add({ ...repo, id: "R_new" });
  expect(await upgraded.repos.count()).toBe(2);
  await upgraded.delete();
});
