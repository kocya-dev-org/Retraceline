import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, test } from "vitest";
import { exportSettings, importSettings, parseBackup } from "./backup";
import { addRepoToProject, createProject } from "./projects";
import { type Repo, RetracelineDb } from "./schema";
import { loadAiRules, saveAiRules } from "./settings";

const repo: Repo = { id: "R_1", owner: "o", name: "n", defaultBranch: "main" };
let source: RetracelineDb;
let target: RetracelineDb;
let projectId: string;

beforeEach(async () => {
  source = new RetracelineDb(crypto.randomUUID());
  target = new RetracelineDb(crypto.randomUUID());
  await createProject(source, "アプリ");
  projectId = (await source.projects.toCollection().first())?.id ?? "";
  await addRepoToProject(source, projectId, repo);
});
afterEach(async () => {
  await source.delete();
  await target.delete();
});

const exported = async () => JSON.stringify(await exportSettings(source));

test("書き出した設定を別のブラウザで読み込むと、同じ設定になる。PAT は含まない", async () => {
  await source.tokens.add({ owner: "o", token: "secret-token", expiresOn: null });
  await source.projects.update(projectId, { deployBranches: { R_1: "release" } });
  await saveAiRules(source, [{ tool: "社内 AI", value: "our-agent" }]);
  const text = await exported();
  expect(text).not.toContain("secret-token");

  await importSettings(target, parseBackup(text));
  expect(await target.projects.toArray()).toEqual(await source.projects.toArray());
  expect(await target.repos.toArray()).toEqual([repo]);
  expect(await loadAiRules(target)).toEqual([{ tool: "社内 AI", value: "our-agent" }]);
});

test("同じプロジェクトは置き換え、使わなくなったリポジトリを消す。ほかのプロジェクトは残す", async () => {
  const backup = parseBackup(await exported());
  await addRepoToProject(source, projectId, { ...repo, id: "R_2", name: "later" });
  await createProject(source, "別のアプリ");
  await importSettings(source, backup);
  expect(await source.repos.toCollection().primaryKeys()).toEqual(["R_1"]);
  expect((await source.projects.toArray()).map(({ name }) => name).toSorted()).toEqual(
    ["アプリ", "別のアプリ"].toSorted(),
  );
});

test.each([
  ["JSON ではない", "{", "壊れています"],
  ["ほかのアプリの JSON", "{}", "書き出した設定ファイルではありません"],
  ["新しい版", '{"app":"retraceline","version":2}', "対応していない版"],
  ["項目の不足", '{"app":"retraceline","version":1,"projects":[{}]}', "壊れています"],
])("読み込めないファイルを断る: %s", (_, text, message) => {
  expect(() => parseBackup(text)).toThrow(message);
});

test("一覧にないリポジトリを使うプロジェクトや、存在しない日付を断る", async () => {
  const backup = await exportSettings(source);
  expect(() => parseBackup(JSON.stringify({ ...backup, repos: [] }))).toThrow("壊れています");
  const projects = backup.projects.map((project) => ({ ...project, syncFrom: "2026-13-01" }));
  expect(() => parseBackup(JSON.stringify({ ...backup, projects }))).toThrow("壊れています");
});
