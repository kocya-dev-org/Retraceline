import { useSearch } from "@tanstack/react-router";
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo, useState } from "react";
import { db, type Kind, type Project, type PullRequest, type Repo } from "@/db/schema";
import { loadAiRules } from "@/db/settings";
import { type Classifier, createClassifier } from "@/domain/ai";
import { type Bucket, resolveDays, type Span, toBuckets, toSpan } from "@/domain/period";
import { assigneesOf } from "@/domain/pull-requests";
import { toLocalDay } from "@/domain/timestamp";
import type { AnalysisSearch } from "./search";

/** 選んだ期間に対して、まだ取得していない範囲があるリポジトリ */
export type Gap = { repo: Repo; coveredFrom: string | null };

export type Analysis = {
  project: Project;
  repos: Repo[];
  first: string;
  span: Span;
  buckets: Bucket[];
  /** 担当者で絞り込んだ、すべての期間の PR */
  pullRequests: PullRequest[];
  classifier: Classifier;
};

async function loadData(projectId: string | undefined, kind: Kind) {
  const projects = (await db.projects.toArray()).toSorted((a, b) => a.name.localeCompare(b.name));
  const project = projects.find(({ id }) => id === projectId) ?? projects[0];
  if (!project) return { projects, selected: null };
  const repos = (await db.repos.bulkGet(project.repoIds)).filter((repo) => repo !== undefined);
  const states = await db.syncStates.bulkGet(repos.map(({ id }): [string, Kind] => [id, kind]));
  return {
    projects,
    selected: {
      project,
      repos,
      coverage: repos.map((repo, index) => ({
        repo,
        coveredFrom: states[index]?.coveredFrom ?? null,
      })),
      pullRequests: await db.pullRequests.where("repoId").anyOf(project.repoIds).toArray(),
      rules: await loadAiRules(db),
    },
  };
}

export function usePullRequests() {
  const search: AnalysisSearch = useSearch({ from: "__root__" });
  const [today] = useState(() => toLocalDay(new Date()));
  const data = useLiveQuery(() => loadData(search.project, "pullRequests"), [search.project]);
  const { period = "3m", interval = "week", from, to, assignee } = search;

  const time = useMemo(() => {
    const { first, last } = resolveDays(period, today, { from, to });
    return { first, last, span: toSpan(first, last), buckets: toBuckets(first, last, interval) };
  }, [period, interval, from, to, today]);

  const selected = data?.selected;
  const analysis = useMemo<Analysis | null>(() => {
    if (!selected) return null;
    const { project, repos, pullRequests, rules } = selected;
    return {
      project,
      repos,
      first: time.first,
      span: time.span,
      buckets: time.buckets,
      pullRequests: assignee
        ? pullRequests.filter((item) => assigneesOf(item).includes(assignee))
        : pullRequests,
      classifier: createClassifier(rules),
    };
  }, [selected, time, assignee]);

  const assignees = useMemo(() => {
    const names = new Set(selected?.pullRequests.flatMap(assigneesOf));
    if (assignee) names.add(assignee);
    return [...names].toSorted((a, b) => a.localeCompare(b));
  }, [selected, assignee]);

  const gaps: Gap[] = (selected?.coverage ?? []).filter(
    ({ coveredFrom }) => coveredFrom === null || coveredFrom > time.span.from,
  );
  return {
    loading: data === undefined,
    projects: data?.projects ?? [],
    analysis,
    assignees,
    gaps,
    filters: { period, interval, assignee, first: time.first, last: time.last, today },
  };
}
