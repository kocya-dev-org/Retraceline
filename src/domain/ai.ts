import type { Actor, AiRule, Commit, PullRequest } from "@/db/schema";
import { sum } from "./stats";

/** 既定のルール。設定画面で変えられる */
export const defaultAiRules: AiRule[] = [
  { tool: "Claude Code", value: "claude" },
  { tool: "Claude Code", value: "noreply@anthropic.com" },
  { tool: "GitHub Copilot", value: "Copilot" },
  { tool: "GitHub Copilot", value: "copilot-swe-agent" },
  { tool: "GitHub Copilot", value: "copilot@github.com" },
  { tool: "Cursor", value: "cursoragent" },
  { tool: "Cursor", value: "cursoragent@cursor.com" },
  { tool: "Codex", value: "noreply@openai.com" },
  { tool: "Codex", value: "codex@openai.com" },
  { tool: "Devin", value: "devin-ai-integration" },
];

export const workers = ["ai", "human", "automation"] as const;
/** ai: AI協業。human: 人のみ。automation: Dependabot などの自動化 */
export type Worker = (typeof workers)[number];

const NOREPLY = "@users.noreply.github.com";

export const normalizeAccount = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/\[bot\]$/, "");

/** メールアドレスから、照合する値を取り出す。GitHub の noreply 形式はログイン名に直す */
function accountsOf(email: string): string[] {
  const address = email.toLowerCase();
  if (!address.endsWith(NOREPLY)) return [address];
  const login = address.slice(0, -NOREPLY.length).replace(/^\d+\+/, "");
  return [address, normalizeAccount(login)];
}

const isBotEmail = (email: string) => email.toLowerCase().endsWith(`[bot]${NOREPLY}`);

export type Classifier = {
  account: (actor: Actor | null) => Worker;
  pullRequest: (pullRequest: PullRequest) => Worker;
  commit: (commit: Commit) => Worker;
};

export function createClassifier(rules: readonly AiRule[]): Classifier {
  const known = new Set(rules.map((rule) => normalizeAccount(rule.value)));
  const isAi = (login: string | null | undefined, email = "") =>
    (login ? known.has(normalizeAccount(login)) : false) ||
    accountsOf(email).some((account) => known.has(account));

  const commit = ({ author, coAuthors }: Commit): Worker => {
    if (isAi(author.login, author.email)) return "ai";
    if (coAuthors.some((person) => isAi(null, person.email))) return "ai";
    return author.login?.endsWith("[bot]") || isBotEmail(author.email) ? "automation" : "human";
  };
  const account = (actor: Actor | null): Worker => {
    if (isAi(actor?.login)) return "ai";
    return actor?.isBot ? "automation" : "human";
  };
  return {
    account,
    commit,
    pullRequest: ({ author, commits }) => {
      return commits.some((item) => commit(item) === "ai") ? "ai" : account(author);
    },
  };
}

export const measures = ["pullRequests", "lines", "commits"] as const;
/** 割合の数え方。PR の件数、変更行数、コミット数 */
export type Measure = (typeof measures)[number];

export type WorkerTotals = Record<Worker, number>;

export function countByWorker(
  pullRequests: readonly PullRequest[],
  classifier: Classifier,
  measure: Measure,
): WorkerTotals {
  const totals: WorkerTotals = { ai: 0, human: 0, automation: 0 };
  for (const item of pullRequests) {
    if (measure === "commits") {
      for (const commit of item.commits) totals[classifier.commit(commit)] += 1;
    } else {
      totals[classifier.pullRequest(item)] +=
        measure === "lines" ? item.additions + item.deletions : 1;
    }
  }
  return totals;
}

/** 全体に占める割合。1 件もなければ null */
export function shareOf(totals: WorkerTotals, worker: Worker): number | null {
  const total = sum(Object.values(totals));
  return total === 0 ? null : totals[worker] / total;
}
