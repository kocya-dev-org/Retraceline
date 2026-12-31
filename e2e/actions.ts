import type { Page } from "@playwright/test";

// 設定画面での操作

export async function registerToken(page: Page, token = "good-token") {
  await page.getByLabel("オーナー", { exact: true }).fill("Octo");
  await page.getByRole("textbox", { name: "PAT", exact: true }).fill(token);
  await page.getByRole("button", { name: "PAT を登録" }).click();
}

export async function addProject(page: Page) {
  await page.getByLabel("プロジェクト名").fill("アプリ");
  await page.getByRole("button", { name: "追加", exact: true }).click();
}

export async function addRepo(page: Page, name = "octo/app") {
  await page.getByLabel("リポジトリを追加").fill(name);
  await page.getByRole("button", { name: "リポジトリを追加" }).click();
}

export const repoRow = (page: Page) => page.getByRole("listitem", { name: "octo/app" });
export const branch = (page: Page) => page.getByLabel("デプロイ対象のブランチ");
export const syncButton = (page: Page) => page.getByRole("button", { name: "同期する" });
