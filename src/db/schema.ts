import { Dexie, type EntityTable, type Table } from "dexie";

/** GitHub が返す形式(秒まで、UTC)の日時。文字列のまま前後を比べられる */
export type Timestamp = string;

export type Kind = "issues" | "pullRequests";
export const kinds: readonly Kind[] = ["pullRequests", "issues"];

export type Project = {
  id: string;
  name: string;
  repoIds: string[];
  /** この日以降に更新された項目を取得する(YYYY-MM-DD) */
  syncFrom: string;
  /** リポジトリごとの、デプロイ先とみなすブランチ */
  deployBranches: Record<string, string>;
};

export type Repo = { id: string; owner: string; name: string; defaultBranch: string };

export type Actor = { login: string; isBot: boolean };
export type Label = { name: string; color: string };

type ItemBase = {
  id: string;
  repoId: string;
  number: number;
  title: string;
  url: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  closedAt: Timestamp | null;
  author: Actor | null;
  assignees: Actor[];
  labels: Label[];
};

export type IssueEvent =
  | { type: "labeled" | "unlabeled"; at: Timestamp; label: string }
  | { type: "closed" | "reopened"; at: Timestamp };

export type Issue = ItemBase & {
  state: "OPEN" | "CLOSED";
  stateReason: string | null;
  events: IssueEvent[];
};

export type Review = {
  id: string;
  state: string;
  submittedAt: Timestamp | null;
  author: Actor | null;
};

export type CommitPerson = { name: string; email: string };
export type Commit = {
  oid: string;
  authoredAt: Timestamp;
  author: CommitPerson & { login: string | null };
  coAuthors: CommitPerson[];
};

export type PullRequest = ItemBase & {
  state: "OPEN" | "CLOSED" | "MERGED";
  isDraft: boolean;
  baseBranch: string;
  mergedAt: Timestamp | null;
  additions: number;
  deletions: number;
  changedFiles: number;
  reviews: Review[];
  commits: Commit[];
};

export type Item = Issue | PullRequest;

/** 途中の同期。保存してあるので、タブを閉じても続きから再開できる */
export type SyncJob = {
  id: string;
  /** recent は新しい順、open は取得範囲より古いオープン項目を古い順に読む */
  phase: "recent" | "open";
  from: Timestamp;
  /** recent で読む範囲の下限 */
  lower: Timestamp;
  /** 最初のページで見た最新の更新時刻。完了後に次回の基準時刻になる */
  newest: Timestamp | null;
  cursor: string | null;
};

export type SyncState = {
  repoId: string;
  kind: Kind;
  /** この時刻以降に更新された項目は取得済み */
  coveredFrom: Timestamp | null;
  /** 次回の差分取得の基準時刻 */
  mark: Timestamp | null;
  job: SyncJob | null;
  /** 画面に表示する、最後に完了した時刻 */
  completedAt: Timestamp | null;
};

export type Token = { owner: string; token: string; expiresOn: string | null };

/** AI とみなすアカウント。value に @ があればメールアドレス、なければログイン名 */
export type AiRule = { tool: string; value: string };
export type Setting = { key: "aiRules"; value: AiRule[] };

export class RetracelineDb extends Dexie {
  projects!: EntityTable<Project, "id">;
  repos!: EntityTable<Repo, "id">;
  issues!: EntityTable<Issue, "id">;
  pullRequests!: EntityTable<PullRequest, "id">;
  syncStates!: Table<SyncState, [string, Kind]>;
  tokens!: EntityTable<Token, "owner">;
  settings!: EntityTable<Setting, "key">;

  constructor(name = "retraceline") {
    super(name);
    this.version(1).stores({
      projects: "id",
      repos: "id, &[owner+name]",
      issues: "id, repoId, [repoId+createdAt], [repoId+closedAt], [repoId+updatedAt]",
      pullRequests:
        "id, repoId, [repoId+createdAt], [repoId+mergedAt], [repoId+closedAt], [repoId+updatedAt]",
      syncStates: "[repoId+kind], repoId",
      tokens: "owner",
    });
    // 名前は別のリポジトリに使い回されることがあるため、一意にしない
    this.version(2).stores({ repos: "id" });
    this.version(3).stores({ settings: "key" });
  }
}

export const db = new RetracelineDb();
