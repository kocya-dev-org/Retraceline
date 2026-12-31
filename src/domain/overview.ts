import type { Issue, Project, PullRequest } from "@/db/schema";
import { type Classifier, countByWorker, shareOf } from "./ai";
import { isOpenBefore } from "./issues";
import { isWithin, type Span } from "./period";
import { isDeploy, leadTimeQuantile } from "./pull-requests";
import { summarizeReviews } from "./reviews";

type Source = {
  project: Project;
  pullRequests: readonly PullRequest[];
  issues: readonly Issue[];
  classifier: Classifier;
  assignee: string | undefined;
};

export type Overview = {
  deploys: PullRequest[];
  /** リードタイムの中央値(時間単位) */
  leadTime: number | null;
  merged: number;
  aiShare: number | null;
  /** 人がレビューした PR の数 */
  reviewed: number;
  issuesCreated: number;
  issuesClosed: number;
  /** 期間の終わりにオープンだった Issue の数 */
  issuesOpen: number;
};

/** 期間の主要指標。各分析画面と同じ数え方をする */
export function summarize(source: Source, span: Span): Overview {
  const { project, pullRequests, issues, classifier, assignee } = source;
  const merged = pullRequests.filter((item) => isWithin(item.mergedAt, span));
  const deploys = merged.filter((item) => isDeploy(item, project));
  const reviews = summarizeReviews(pullRequests, span, {
    classifier,
    assignee,
    includeBots: false,
  });
  return {
    deploys,
    leadTime: leadTimeQuantile(deploys, 0.5),
    merged: merged.length,
    aiShare: shareOf(countByWorker(merged, classifier, "pullRequests"), "ai"),
    reviewed: reviews.pullRequests.length,
    issuesCreated: issues.filter((issue) => isWithin(issue.createdAt, span)).length,
    issuesClosed: issues.filter((issue) => isWithin(issue.closedAt, span)).length,
    issuesOpen: issues.filter((issue) => isOpenBefore(issue, span.to)).length,
  };
}
