import type { PullRequest } from "@/db/schema";
import type { Classifier } from "./ai";
import { assigneesOf, UNKNOWN } from "./assignees";
import { isWithin, type Span } from "./period";

type Options = {
  classifier: Classifier;
  /** AI や bot によるレビューも数える */
  includeBots: boolean;
  /** この担当者へのレビューだけを数える */
  assignee?: string | undefined;
};

/** 人と、その人がレビューした(された)PR */
type Person = { name: string; items: PullRequest[] };

export type ReviewSummary = {
  reviewers: Person[];
  assignees: Person[];
  /** レビューされた PR。重複はない */
  pullRequests: PullRequest[];
  /** reviewer が assignee の PR をレビューしたもの */
  reviewed: (reviewer: string, assignee: string) => PullRequest[];
};

/** 期間内にレビューを提出した人。作成者は自分の PR に返信するため除く */
export function reviewersOf(
  { author, reviews }: PullRequest,
  span: Span,
  { classifier, includeBots }: Options,
): Set<string> {
  const submitted = reviews.filter(
    (review) =>
      isWithin(review.submittedAt, span) &&
      (includeBots || classifier.account(review.author) === "human"),
  );
  const names = new Set(submitted.map((review) => review.author?.login ?? UNKNOWN));
  if (author) names.delete(author.login);
  return names;
}

type Groups = Map<string, Set<PullRequest>>;

function add(groups: Groups, name: string, item: PullRequest) {
  groups.set(name, (groups.get(name) ?? new Set()).add(item));
}

function toPeople(groups: Groups): Person[] {
  return [...groups]
    .map(([name, items]) => ({ name, items: [...items] }))
    .toSorted((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));
}

/** 誰が誰の PR をレビューしたか。同じ PR を何度レビューしても 1 件とし、自分へのレビューは除く */
export function summarizeReviews(
  pullRequests: readonly PullRequest[],
  span: Span,
  options: Options,
): ReviewSummary {
  const reviewers = new Map<string, Set<PullRequest>>();
  const assignees = new Map<string, Set<PullRequest>>();
  const pairs = new Map<string, Map<string, PullRequest[]>>();
  const all = new Set<PullRequest>();

  for (const item of pullRequests) {
    const targets = assigneesOf(item).filter(
      (name) => options.assignee === undefined || name === options.assignee,
    );
    for (const reviewer of reviewersOf(item, span, options)) {
      for (const assignee of targets) {
        if (reviewer === assignee) continue;
        all.add(item);
        add(reviewers, reviewer, item);
        add(assignees, assignee, item);
        const row = pairs.get(reviewer) ?? new Map<string, PullRequest[]>();
        row.set(assignee, [...(row.get(assignee) ?? []), item]);
        pairs.set(reviewer, row);
      }
    }
  }
  return {
    reviewers: toPeople(reviewers),
    assignees: toPeople(assignees),
    pullRequests: [...all],
    reviewed: (reviewer, assignee) => pairs.get(reviewer)?.get(assignee) ?? [],
  };
}
