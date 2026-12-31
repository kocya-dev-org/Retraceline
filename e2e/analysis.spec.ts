import { expect, type Page, test } from "@playwright/test";
import { addProject, addRepo, registerToken, repoRow, syncButton } from "./actions";
import { connection, FakeGitHub, type FakeItem } from "./fake-github";

const user = (login: string, type = "User") => ({ __typename: type, login });

type Options = {
  createdAt: string;
  firstCommit: string;
  mergedAt?: string;
  author?: string;
  bot?: boolean;
  assignee?: string;
  coAuthor?: string;
  base?: string;
  /** レビュアーと状態。提出は最初のコミットと同じ時刻とする */
  reviews?: [login: string, state: string][];
  size?: [files: number, additions: number, deletions: number];
};

function pullRequest(number: number, closedAt: string, options: Options): FakeItem {
  const { author = "alice", size = [1, 1, 1] } = options;
  const commit = {
    oid: `c${number}`,
    authoredDate: options.firstCommit,
    message: options.coAuthor ? `x\n\nCo-Authored-By: ${options.coAuthor}` : "x",
    author: { name: author, email: `${author}@example.com`, user: { login: author } },
  };
  return {
    number,
    updatedAt: closedAt,
    open: false,
    fields: {
      state: options.mergedAt ? "MERGED" : "CLOSED",
      createdAt: options.createdAt,
      mergedAt: options.mergedAt ?? null,
      author: user(author, options.bot ? "Bot" : "User"),
      assignedActors: { nodes: options.assignee ? [user(options.assignee)] : [] },
      baseRefName: options.base ?? "main",
      changedFiles: size[0],
      additions: size[1],
      deletions: size[2],
      commits: connection([{ commit }]),
      reviews: connection(
        (options.reviews ?? []).map(([login, state], index) => ({
          id: `R${number}-${index}`,
          state,
          submittedAt: options.firstCommit,
          author: user(login, login === "coderabbitai" ? "Bot" : "User"),
        })),
      ),
    },
  };
}

const merged = (number: number, mergedAt: string, options: Omit<Options, "mergedAt">) =>
  pullRequest(number, mergedAt, { ...options, mergedAt });

type IssueOptions = { closedAt?: string; labels?: string[]; assignees?: string[] };

function issue(
  number: number,
  createdAt: string,
  { closedAt, labels = [], assignees = [] }: IssueOptions,
  events: [type: string, createdAt: string, label?: string][],
): FakeItem {
  return {
    number,
    updatedAt: events.at(-1)?.[1] ?? createdAt,
    open: !closedAt,
    fields: {
      createdAt,
      closedAt: closedAt ?? null,
      labels: { nodes: labels.map((name) => ({ name, color: "ededed" })) },
      assignedActors: { nodes: assignees.map((login) => user(login)) },
      timelineItems: connection(
        events.map(([type, at, label]) => ({
          __typename: `${type}Event`,
          createdAt: at,
          ...(label && { label: { name: label } }),
        })),
      ),
    },
  };
}

const issues = [
  // 作成から 48 時間でクローズ
  issue(
    10,
    "2026-06-09T03:00:00Z",
    { closedAt: "2026-06-11T03:00:00Z", labels: ["bug"], assignees: ["alice"] },
    [
      ["Labeled", "2026-06-09T03:00:00Z", "bug"],
      ["Closed", "2026-06-11T03:00:00Z"],
    ],
  ),
  // 期間より前からオープン
  issue(11, "2026-01-10T03:00:00Z", { labels: ["bug", "enhancement"], assignees: ["bob"] }, [
    ["Labeled", "2026-01-10T03:00:00Z", "bug"],
    ["Labeled", "2026-06-01T03:00:00Z", "enhancement"],
  ]),
  // 再オープンし、作成から 29 日でクローズ
  issue(12, "2026-05-12T03:00:00Z", { closedAt: "2026-06-10T03:00:00Z" }, [
    ["Closed", "2026-05-13T03:00:00Z"],
    ["Reopened", "2026-05-27T03:00:00Z"],
    ["Closed", "2026-06-10T03:00:00Z"],
  ]),
  issue(13, "2026-06-08T04:00:00Z", { assignees: ["alice", "bob"] }, []),
];

const card = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const stat = (page: Page, label: string | RegExp) =>
  page.getByRole("term").filter({ hasText: label }).locator("xpath=following-sibling::dd[1]");
const row = (page: Page, table: string, name: string) =>
  page.getByRole("table", { name: table }).getByRole("row", { name });

test.beforeEach(async ({ page }) => {
  const github = new FakeGitHub();
  github.pageSize = 10;
  github.repo.pullRequests.push(
    // AI協業。コミットから 24 時間
    merged(1, "2026-06-10T03:00:00Z", {
      createdAt: "2026-06-09T04:00:00Z",
      firstCommit: "2026-06-09T03:00:00Z",
      coAuthor: "Claude <noreply@anthropic.com>",
      size: [4, 100, 20],
      reviews: [
        ["bob", "CHANGES_REQUESTED"],
        ["bob", "APPROVED"],
        ["alice", "COMMENTED"],
        ["coderabbitai", "COMMENTED"],
      ],
    }),
    // 担当者が作成者と違う。コミットから 72 時間
    merged(2, "2026-06-11T03:00:00Z", {
      createdAt: "2026-06-08T04:00:00Z",
      firstCommit: "2026-06-08T03:00:00Z",
      author: "bob",
      assignee: "carol",
      size: [2, 40, 40],
      reviews: [["alice", "APPROVED"]],
    }),
    // 自動化。コミットから 1 時間
    merged(3, "2026-05-12T04:00:00Z", {
      createdAt: "2026-05-12T03:10:00Z",
      firstCommit: "2026-05-12T03:00:00Z",
      author: "dependabot",
      bot: true,
      size: [1, 2, 2],
    }),
    // デプロイ対象ではないブランチへのマージ
    merged(4, "2026-05-13T03:00:00Z", {
      createdAt: "2026-05-12T03:00:00Z",
      firstCommit: "2026-05-12T03:00:00Z",
      base: "develop",
      reviews: [["carol", "COMMENTED"]],
      size: [1, 10, 0],
    }),
    pullRequest(5, "2026-06-01T03:00:00Z", {
      createdAt: "2026-05-20T03:00:00Z",
      firstCommit: "2026-05-20T03:00:00Z",
      author: "bob",
    }),
    // 直近 3 ヶ月より前
    merged(6, "2025-10-01T03:00:00Z", {
      createdAt: "2025-09-30T03:00:00Z",
      firstCommit: "2025-09-30T03:00:00Z",
    }),
  );
  github.repo.issues.push(...issues);
  await github.install(page);
  await page.clock.setFixedTime("2026-06-15T03:00:00Z");
  await page.goto("./#/settings");
});

async function syncAll(page: Page) {
  await registerToken(page);
  await addProject(page);
  await addRepo(page);
  await syncButton(page).click();
  await expect(repoRow(page)).toContainText("同期が完了しました");
}

const open = (page: Page, name: string) =>
  page.getByRole("navigation").getByRole("link", { name, exact: true }).click();

test("Four Keys の数値が、固定データから計算した値と一致する", async ({ page }) => {
  await syncAll(page);
  await open(page, "Four Keys");
  await expect(stat(page, "デプロイ回数")).toHaveText("3");
  await expect(stat(page, "1週あたり")).toHaveText("0.2");
  await expect(stat(page, "中央値")).toHaveText("24時間");
  await expect(stat(page, "75パーセンタイル")).toHaveText("2日");

  await card(page, "リードタイムの分布").getByText("表で見る").click();
  await expect(row(page, "リードタイムの分布", "1日未満")).toContainText("1日未満1");

  // 区間を選ぶと、元になった PR が出る
  await card(page, "デプロイ頻度").getByText("表で見る").click();
  await page.getByRole("button", { name: "2026/6/8 からの週" }).first().click();
  const list = page.getByRole("list", { name: "デプロイした PR" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByRole("link", { name: "app#2" })).toHaveAttribute(
    "href",
    "https://github.com/octo/app/issues/2",
  );
});

test("グラフを押しても、その区間の PR が出る", async ({ page }) => {
  await syncAll(page);
  await page.goto("./#/four-keys?interval=month&period=1m");
  const chart = card(page, "デプロイ頻度");
  const bar = chart.locator(".recharts-bar-rectangle path").last();
  await bar.click();
  await expect(chart.getByRole("heading", { name: "2026/6 の内訳" })).toBeVisible();
  await expect(chart.getByRole("listitem")).toHaveCount(2);
  // 折れ線も、点の位置で同じ区間が選ばれる
  const trend = card(page, "変更のリードタイム");
  await trend.locator(".recharts-line-dot").last().click();
  await expect(trend.getByRole("heading", { name: "2026/6 の内訳" })).toBeVisible();
  await chart.getByRole("button", { name: "閉じる" }).click();
  await expect(chart.getByRole("heading", { name: "2026/6 の内訳" })).toBeHidden();
});

test("PR 分析の件数、AI協業の割合、担当者別の表が一致する", async ({ page }) => {
  await syncAll(page);
  await open(page, "PR");
  await expect(stat(page, "作成")).toHaveText("5");
  await expect(stat(page, "マージせずクローズ")).toHaveText("1");
  await expect(stat(page, "AI協業の割合")).toHaveText("25%");
  await expect(page.getByText("変更行数では 56%、コミット数では 25%")).toBeVisible();

  await expect(row(page, "変更の大きさ", "追加行数")).toHaveText("追加行数15225");
  await expect(row(page, "担当者別", "alice")).toHaveText("alice22051102050%");
  await expect(row(page, "担当者別", "carol")).toHaveText("carol110240400%");
  await expect(row(page, "担当者別", "bob")).toHaveText("bob101000–");

  const share = card(page, "AI協業の割合");
  await share.getByText("表で見る").click();
  const week = row(page, "AI協業の割合", "2026/6/8 からの週");
  await expect(week).toHaveText("2026/6/8 からの週50%50%0%");
  await page.getByLabel("AI協業の割合の数え方").selectOption("変更行数");
  await expect(week).toHaveText("2026/6/8 からの週60%40%0%");
});

test("条件を変えると数値と URL が変わり、開き直しても同じ表示になる", async ({ page }) => {
  await syncAll(page);
  await open(page, "PR");
  await page.getByLabel("期間").selectOption("直近1年");
  await expect(stat(page, "作成")).toHaveText("6");
  await page.getByLabel("間隔").selectOption("月");
  await page.getByLabel("担当者", { exact: true }).selectOption("alice");
  await expect(stat(page, "作成")).toHaveText("3");
  expect(page.url()).toContain("period=1y");

  await page.reload();
  await expect(stat(page, "作成")).toHaveText("3");
  await expect(page.getByLabel("担当者", { exact: true })).toHaveValue("alice");

  // 画面を移っても条件を引き継ぐ
  await open(page, "Four Keys");
  await expect(page.getByLabel("間隔")).toHaveValue("month");
  await expect(stat(page, "デプロイ回数")).toHaveText("2");
});

test("取得していない期間を選ぶと、その場で追加で取得できる", async ({ page }) => {
  await syncAll(page);
  await open(page, "PR");
  await page.getByLabel("期間").selectOption("カスタム");
  await expect(page.getByLabel("開始日")).toHaveValue("2026-03-16");
  await expect(page.getByText("まだ取得していません")).toBeHidden();
  await page.getByLabel("開始日").fill("2025-01-01");
  await expect(page.getByText("2025-06-15 以降だけ取得済み")).toBeVisible();
  await page.getByRole("button", { name: "追加で取得" }).click();
  await expect(page.getByText("まだ取得していません")).toBeHidden();
});

test("プロジェクトがなければ、設定画面へ案内する", async ({ page }) => {
  await page.goto("./#/pulls?period=bogus&from=xyz");
  await expect(page.getByText("プロジェクトがありません")).toBeVisible();
  await page.getByRole("link", { name: "設定を開く" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "設定" })).toBeVisible();
});

test("Issue 分析の件数、残数の推移、ラベル別と担当者別の表が一致する", async ({ page }) => {
  await syncAll(page);
  await open(page, "Issue");
  await expect(stat(page, "作成")).toHaveText("3");
  await expect(stat(page, "クローズ")).toHaveText("2");
  await expect(page.getByText("クローズまでの中央値は 15.5日")).toBeVisible();
  await expect(stat(page, "オープン残数")).toHaveText("2");
  await expect(stat(page, "ラベルなしの割合")).toHaveText("67%");

  // 再オープンした Issue が、その間だけ残数に入る
  const remaining = card(page, "オープン残数の推移");
  await remaining.getByText("表で見る").click();
  const count = (week: string) => row(page, "オープン残数の推移", week).getByRole("cell");
  await expect(count("2026/5/11 からの週")).toHaveText("1");
  await expect(count("2026/5/25 からの週")).toHaveText("2");
  await remaining.getByRole("button", { name: "2026/5/25 からの週" }).click();
  await expect(remaining.getByRole("link", { name: "app#12" })).toBeVisible();

  await expect(row(page, "ラベル別", "bug").getByRole("cell")).toHaveText(["1", "1", "1"]);
  await expect(row(page, "ラベル別", "enhancement").getByRole("cell")).toHaveText(["0", "1", "1"]);
  await expect(row(page, "ラベル別", "ラベルなし").getByRole("cell")).toHaveText(["2", "1", "–"]);
  await page.getByRole("button", { name: "ラベルなし" }).click();
  await expect(page.getByRole("list", { name: "期間内に作成" }).getByRole("listitem")).toHaveCount(
    2,
  );

  const cells = (name: string) => row(page, "担当者別", name).getByRole("cell");
  await expect(cells("alice")).toHaveText(["2", "1", "1", "2日"]);
  await expect(cells("bob")).toHaveText(["1", "0", "2", "–"]);
  await expect(cells("担当者なし")).toHaveText(["1", "1", "0", "29日"]);

  await page.getByLabel("担当者", { exact: true }).selectOption("担当者なし");
  await expect(stat(page, "作成")).toHaveText("1");
});

test("レビュー分析のマトリクスとレビュアー別の表が一致する", async ({ page }) => {
  await syncAll(page);
  await open(page, "レビュー");
  await expect(stat(page, "レビューされた PR")).toHaveText("3");
  await expect(stat(page, "レビュアーの人数")).toHaveText("3");
  await expect(stat(page, "最も多いレビュアーの割合")).toHaveText("33%");

  const table = "レビュアーと担当者";
  const cells = (name: string) => row(page, table, name).getByRole("cell");
  await expect(page.getByRole("table", { name: table }).getByRole("columnheader")).toHaveText([
    "レビュアー \\ 担当者",
    "alice",
    "carol",
  ]);
  await expect(cells("bob")).toHaveText(["1", "0"]);
  await expect(cells("alice から")).toHaveText(["–", "1"]);
  await page.getByLabel("表示").selectOption("割合");
  await expect(cells("bob")).toHaveText(["50%", "0"]);
  await page.getByRole("button", { name: "bob から alice へのレビュー" }).click();
  await expect(page.getByRole("link", { name: "app#1" })).toBeVisible();

  await expect(row(page, "レビュアー別", "bob").getByRole("cell")).toHaveText(["1", "1", "1", "0"]);

  await page.getByLabel("AI や bot のレビューも含める").check();
  await expect(cells("coderabbitai")).toHaveText(["50%", "0"]);
  await page.getByLabel("担当者", { exact: true }).selectOption("carol");
  await expect(stat(page, "レビューされた PR")).toHaveText("1");
});

test("概要の指標と、前の期間との差が各画面と一致する", async ({ page }) => {
  await syncAll(page);
  await open(page, "概要");
  await expect(stat(page, "デプロイ回数")).toHaveText("3");
  await page.getByLabel("期間").selectOption("直近1ヶ月");

  const both = (label: string) =>
    page.getByRole("term").filter({ hasText: label }).locator("xpath=following-sibling::dd");
  // 前の期間は 2026-04-15 から 2026-05-15 まで
  await expect(both("デプロイ回数")).toHaveText(["2", "前の期間 1(+1)"]);
  await expect(both("リードタイム")).toHaveText(["2日", "前の期間 1時間(+47時間)"]);
  await expect(both("マージした PR")).toHaveText(["2", "前の期間 2(±0)"]);
  await expect(both("AI協業の割合")).toHaveText(["50%", "前の期間 0%(+50ポイント)"]);
  await expect(both("レビューされた PR")).toHaveText(["2", "前の期間 1(+1)"]);
  await expect(both("作成した Issue")).toHaveText(["2", "前の期間 1(+1)"]);
  await expect(both("クローズした Issue")).toHaveText(["2", "前の期間 0(+2)"]);
  await expect(both("オープンの Issue")).toHaveText(["2", "前の期間 1(+1)"]);
  await expect(card(page, "デプロイ頻度")).toBeVisible();
  await expect(card(page, "変更のリードタイム")).toBeVisible();
});

test("前の期間を取得していなければ、差の代わりに知らせ、その場で取得できる", async ({ page }) => {
  await syncAll(page);
  await page.goto("./#/?period=1y");
  await expect(stat(page, "デプロイ回数")).toHaveText("4");
  await expect(page.getByText("前の期間の一部をまだ取得していないため")).toBeVisible();
  await expect(page.getByText("前の期間 0")).toHaveCount(0);
  await page.getByRole("button", { name: "追加で取得" }).click();
  await expect(page.getByText("前の期間 0(+4)")).toHaveCount(2);
  await expect(page.getByText("前の期間の一部を")).toBeHidden();
});
