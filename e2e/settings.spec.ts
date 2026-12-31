import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { addProject, addRepo, branch, registerToken, repoRow, syncButton } from "./actions";
import { FakeGitHub } from "./fake-github";

let github: FakeGitHub;

test.beforeEach(async ({ page }) => {
  github = new FakeGitHub();
  // 取得開始日の既定(1 年前)は 2025-06-15 になる
  github.repo.pullRequests.push(
    { number: 5, updatedAt: "2026-06-10T00:00:00Z", open: true },
    { number: 4, updatedAt: "2026-05-10T00:00:00Z", open: false },
    { number: 3, updatedAt: "2026-04-10T00:00:00Z", open: false },
    { number: 2, updatedAt: "2024-04-10T00:00:00Z", open: false },
    { number: 1, updatedAt: "2024-03-10T00:00:00Z", open: true },
  );
  github.repo.issues.push({ number: 6, updatedAt: "2026-06-01T00:00:00Z", open: true });
  await github.install(page);
  await page.clock.setFixedTime("2026-06-15T03:00:00Z");
  await page.goto("./#/settings");
});

test("PAT とリポジトリを登録し、同期と差分の取得ができる", async ({ page }) => {
  await registerToken(page);
  await expect(page.getByRole("list", { name: "登録済みの PAT" })).toContainText("octo");
  await addProject(page);
  await addRepo(page);
  await expect(repoRow(page)).toContainText("まだ取得し終えていません");
  await expect(page.getByLabel("取得開始日")).toHaveValue("2025-06-15");

  // 期間内の 3 件と、期間より古いオープンの 1 件
  await syncButton(page).click();
  await expect(repoRow(page)).toContainText("同期が完了しました");
  await expect(repoRow(page)).toContainText("PR 4 件、Issue 1 件");
  await expect(repoRow(page)).toContainText("2025-06-15 以降を取得済み");

  github.repo.pullRequests.push({ number: 7, updatedAt: "2026-06-14T00:00:00Z", open: true });
  await syncButton(page).click();
  await expect(repoRow(page)).toContainText("PR 5 件");

  // 期間を広げると、足りなかった 1 件が加わる
  await page.getByLabel("取得開始日").fill("2024-01-01");
  await syncButton(page).click();
  await expect(repoRow(page)).toContainText("PR 6 件");
  await expect(repoRow(page)).toContainText("2024-01-01 以降を取得済み");
});

test("途中で再読み込みしても、続きのページから再開する", async ({ page }) => {
  await registerToken(page);
  await addProject(page);
  await addRepo(page);
  await expect(repoRow(page)).toBeVisible();

  // 2 ページ目の応答が来ないまま、ページを離れる
  github.hold = () =>
    github.listRequests.length > 1 ? new Promise<void>(() => {}) : Promise.resolve();
  await syncButton(page).click();
  await expect(repoRow(page)).toContainText("PR 2 件");
  await expect.poll(() => github.listRequests.length).toBe(2);
  const interrupted = github.listRequests.at(-1);

  github.hold = null;
  await page.reload();
  await expect(repoRow(page)).toContainText("途中の同期があります");
  await syncButton(page).click();
  await expect(repoRow(page)).toContainText("PR 4 件、Issue 1 件");
  expect(interrupted?.after).not.toBeNull();
  expect(github.listRequests[2]).toEqual(interrupted);
});

test("別のタブが同期している間は、同じリポジトリを同期しない", async ({ page, context }) => {
  await registerToken(page);
  await addProject(page);
  await addRepo(page);
  await expect(repoRow(page)).toBeVisible();

  const held = Promise.withResolvers<void>();
  github.hold = () => held.promise;
  await syncButton(page).click();
  await expect.poll(() => github.listRequests.length).toBe(1);

  const other = await context.newPage();
  await other.goto("./#/settings");
  await syncButton(other).click();
  await expect(repoRow(other)).toContainText("別のタブで同期中です");
  expect(github.listRequests).toHaveLength(1);

  held.resolve();
  await expect(repoRow(page)).toContainText("同期が完了しました");
  await expect(repoRow(other)).toContainText("PR 4 件、Issue 1 件");
});

test("PAT やリポジトリの誤りを知らせる", async ({ page }) => {
  await registerToken(page, "bad-token");
  await expect(page.getByRole("alert")).toContainText("PAT が無効か、有効期限が切れています");
  await expect(page.getByRole("list", { name: "登録済みの PAT" })).toBeHidden();

  await addProject(page);
  await addRepo(page);
  await expect(page.getByRole("alert").last()).toContainText("先に octo の PAT を登録してください");

  await registerToken(page);
  await expect(page.getByRole("list", { name: "登録済みの PAT" })).toBeVisible();
  await addRepo(page, "octo/none");
  await expect(page.getByRole("alert")).toContainText("リポジトリが見つかりません");

  // 登録した後に PAT が失効した場合は、同期のときに知らせる
  await addRepo(page);
  await expect(repoRow(page)).toBeVisible();
  github.validToken = "renewed";
  await syncButton(page).click();
  await expect(repoRow(page).getByRole("alert")).toContainText("PAT が無効か");
});

test("このタブだけの PAT は、別のタブに現れず保存もされない", async ({ page, context }) => {
  await page.getByLabel(/このタブだけで使う/).check();
  await registerToken(page);
  await expect(page.getByRole("list", { name: "登録済みの PAT" })).toContainText("このタブだけ");
  const other = await context.newPage();
  await other.goto("./#/settings");
  await expect(other.getByRole("heading", { name: "PAT" })).toBeVisible();
  await expect(other.getByRole("list", { name: "登録済みの PAT" })).toBeHidden();
});

test("すべて削除すると、PAT と取得したデータが消える", async ({ page }) => {
  await registerToken(page);
  await addProject(page);
  await addRepo(page);
  await syncButton(page).click();
  await expect(repoRow(page)).toContainText("PR 4 件");

  await page.getByRole("button", { name: "すべて削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(repoRow(page)).toBeHidden();
  await page.reload();
  await expect(page.getByRole("heading", { name: "プロジェクトの追加" })).toBeVisible();
  await expect(page.getByRole("list", { name: "登録済みの PAT" })).toBeHidden();

  const remaining = await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("retraceline");
      request.addEventListener("success", () => resolve(request.result));
      request.addEventListener("error", () => reject(request.error));
    });
    const names = [...database.objectStoreNames];
    const transaction = database.transaction(names);
    return Promise.all(
      names.map(
        (name) =>
          new Promise<number>((resolve) => {
            const count = transaction.objectStore(name).count();
            count.addEventListener("success", () => resolve(count.result));
          }),
      ),
    );
  });
  expect(remaining.every((count) => count === 0)).toBe(true);
});

test("同期中のプロジェクトを消すと同期も止まり、ほかのプロジェクトを同期できる", async ({
  page,
}) => {
  await registerToken(page);
  await addProject(page);
  await addRepo(page);
  await expect(repoRow(page)).toBeVisible();
  github.hold = () => new Promise<void>(() => {});
  await syncButton(page).click();
  await expect.poll(() => github.listRequests.length).toBe(1);
  await page.getByRole("button", { name: "プロジェクトを削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(repoRow(page)).toBeHidden();

  github.hold = null;
  await addProject(page);
  await addRepo(page);
  await syncButton(page).click();
  await expect(repoRow(page)).toContainText("同期が完了しました");
});

test("同期中に別のタブでデータを消すと、完了と示さずに止まる", async ({ page, context }) => {
  await registerToken(page);
  await addProject(page);
  await addRepo(page);
  await expect(repoRow(page)).toBeVisible();
  const held = Promise.withResolvers<void>();
  github.hold = () => held.promise;
  await syncButton(page).click();
  await expect.poll(() => github.listRequests.length).toBe(1);

  const other = await context.newPage();
  await other.goto("./#/settings");
  await other.getByRole("button", { name: "取り直す" }).click();
  await other.getByRole("button", { name: "データを消す" }).click();
  await expect(repoRow(page)).not.toContainText("途中の同期があります");
  await expect(repoRow(other)).not.toContainText("途中の同期があります");
  held.resolve();
  await expect(repoRow(page)).toContainText("同期中にデータが消されたため、止めました");
});

test("デプロイ対象のブランチは、別のタブの変更を上書きしない", async ({ page, context }) => {
  await registerToken(page);
  await addProject(page);
  await addRepo(page);
  await branch(page).fill("develop");
  await branch(page).blur();

  const other = await context.newPage();
  await other.goto("./#/settings");
  await expect(branch(other)).toHaveValue("develop");
  await branch(other).fill("release");
  await branch(other).blur();

  await expect(branch(page)).toHaveValue("release");
  await branch(page).focus();
  await branch(page).blur();
  await page.reload();
  await expect(branch(page)).toHaveValue("release");

  // 入力の途中で別のタブが変えても、入力は消えない
  await branch(page).fill("feature");
  await branch(other).fill("hotfix");
  await branch(other).blur();
  await other.reload();
  await expect(branch(other)).toHaveValue("hotfix");
  await expect(branch(page)).toHaveValue("feature");
  await branch(page).blur();
  await expect(branch(other)).toHaveValue("feature");
});

test("PAT の確認中にすべて削除すると、その PAT は後から保存されない", async ({ page }) => {
  const held = Promise.withResolvers<void>();
  let checking = false;
  github.hold = () => {
    checking = true;
    return held.promise;
  };
  await registerToken(page);
  await expect.poll(() => checking).toBe(true);
  await page.getByRole("button", { name: "すべて削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(page.getByRole("button", { name: "PAT を登録" })).toBeEnabled();
  held.resolve();

  await registerToken(page);
  await expect(
    page.getByRole("list", { name: "登録済みの PAT" }).getByRole("listitem"),
  ).toHaveCount(1);
});

test("AI 判定ルールを追加、削除し、既定に戻せる", async ({ page }) => {
  const rules = page.getByRole("list", { name: "AI 判定ルール" });
  await expect(rules).toContainText("noreply@anthropic.com");
  await page.getByRole("button", { name: "noreply@anthropic.com を削除" }).click();
  await expect(rules).not.toContainText("noreply@anthropic.com");

  await page.getByLabel("ツール名").fill("社内 AI");
  await page.getByLabel("ログイン名またはメール").fill("Our-Agent[bot]");
  await page.getByRole("button", { name: "ルールを追加" }).click();
  await expect(rules).toContainText("Our-Agent[bot]");
  await page.getByLabel("ツール名").fill("重複");
  await page.getByLabel("ログイン名またはメール").fill("our-agent");
  await page.getByRole("button", { name: "ルールを追加" }).click();
  await expect(page.getByRole("alert")).toContainText("our-agent は登録済みです");

  await page.getByRole("button", { name: "既定に戻す" }).click();
  await expect(rules).toContainText("noreply@anthropic.com");
  await expect(rules).not.toContainText("Our-Agent[bot]");
});

test("設定を書き出し、データを消した後に読み込むと、元の設定に戻る", async ({ page }) => {
  await registerToken(page);
  await addProject(page);
  await addRepo(page);
  await branch(page).fill("release");
  await branch(page).blur();
  await page.getByRole("button", { name: "noreply@anthropic.com を削除" }).click();

  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "設定を書き出す" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("retraceline-settings-2026-06-15.json");
  const file = await download.path();
  expect(await readFile(file, "utf8")).not.toContain("good-token");

  await page.getByRole("button", { name: "すべて削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(repoRow(page)).toBeHidden();

  const input = page.getByLabel("読み込むファイル");
  await input.setInputFiles({
    name: "x.json",
    mimeType: "application/json",
    buffer: Buffer.from("{}"),
  });
  await expect(page.getByRole("alert")).toContainText("設定ファイルではありません");

  await input.setInputFiles(file);
  await expect(
    page.getByText("プロジェクト 1 件、AI 判定ルール 9 件を読み込みます。"),
  ).toBeVisible();
  await page.getByRole("button", { name: "読み込む", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("設定を読み込みました");
  await expect(branch(page)).toHaveValue("release");
  await expect(page.getByRole("list", { name: "AI 判定ルール" })).not.toContainText(
    "noreply@anthropic.com",
  );

  // PAT は登録し直す。読み込んだリポジトリをそのまま同期できる
  await registerToken(page);
  await syncButton(page).click();
  await expect(repoRow(page)).toContainText("PR 4 件");
});
