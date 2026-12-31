import type { Project, PullRequest } from "@/db/schema";

const HOUR = 60 * 60 * 1000;
export const UNKNOWN = "(不明)";

/** 担当者がいなければ、作成者を担当者とみなす */
export function assigneesOf({ assignees, author }: PullRequest): string[] {
  if (assignees.length > 0) return assignees.map(({ login }) => login);
  return [author?.login ?? UNKNOWN];
}

export function isDeploy(pullRequest: PullRequest, project: Project): boolean {
  return (
    pullRequest.mergedAt !== null &&
    pullRequest.baseBranch === project.deployBranches[pullRequest.repoId]
  );
}

/** 最も早いコミットからマージまでの時間(時間単位)。求められなければ null */
export function leadTimeHours({ mergedAt, commits }: PullRequest): number | null {
  if (mergedAt === null || commits.length === 0) return null;
  const first = Math.min(...commits.map((commit) => Date.parse(commit.authoredAt)));
  // 手元の時計がずれたコミットで負にならないようにする
  return Math.max(Date.parse(mergedAt) - first, 0) / HOUR;
}

/** リードタイムの分布の区切り。upTo は時間単位で、その値を含まない */
export const leadTimeBins = [
  { title: "1時間未満", upTo: 1 },
  { title: "1日未満", upTo: 24 },
  { title: "3日未満", upTo: 72 },
  { title: "1週間未満", upTo: 168 },
  { title: "2週間未満", upTo: 336 },
  { title: "2週間以上", upTo: Number.POSITIVE_INFINITY },
];

export function groupByLeadTime(pullRequests: readonly PullRequest[]): PullRequest[][] {
  const groups = leadTimeBins.map((): PullRequest[] => []);
  for (const item of pullRequests) {
    const hours = leadTimeHours(item);
    if (hours === null) continue;
    groups[leadTimeBins.findIndex(({ upTo }) => hours < upTo)]?.push(item);
  }
  return groups;
}
