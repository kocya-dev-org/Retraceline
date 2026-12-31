import { expect, test } from "@playwright/test";

const pages = [
  { name: "概要", hash: "#/" },
  { name: "Issue", hash: "#/issues" },
  { name: "PR", hash: "#/pulls" },
  { name: "レビュー", hash: "#/reviews" },
  { name: "Four Keys", hash: "#/four-keys" },
  { name: "設定", hash: "#/settings" },
];

test("メニューから全画面へ移動でき、再読み込みしても同じ画面が開く", async ({ page }) => {
  await page.goto("./");
  for (const { name, hash } of pages) {
    const link = page.getByRole("navigation").getByRole("link", { name, exact: true });
    await link.click();
    await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect(page).toHaveTitle(`${name} | Retraceline`);
    expect(new URL(page.url()).hash || "#/").toBe(hash);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
  }
});

test("存在しない画面から概要に戻れる", async ({ page }) => {
  await page.goto("./#/unknown");
  await expect(page.getByRole("heading", { name: "ページが見つかりません" })).toBeVisible();
  await page.getByRole("link", { name: "概要に戻る" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "概要" })).toBeVisible();
});

test("GitHub API 以外への通信は CSP で止まる", async ({ page }) => {
  // 通信が実際に外へ出ないよう、すべて固定の応答に差し替える
  await page.route(/^https:/, (route) =>
    route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, body: "{}" }),
  );
  await page.goto("./");
  const canFetch = (url: string) =>
    page.evaluate(
      (target) =>
        fetch(target).then(
          () => true,
          () => false,
        ),
      url,
    );
  expect(await canFetch("https://api.github.com/zen")).toBe(true);
  expect(await canFetch("https://example.com/")).toBe(false);
});
