import { useSearch } from "@tanstack/react-router";
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo, useState } from "react";
import { db, type Issue, type Kind, type Project, type PullRequest, type Repo } from "@/db/schema";
import { loadAiRules } from "@/db/settings";
import { type Classifier, createClassifier } from "@/domain/ai";
import { type Bucket, resolveDays, type Span, toBuckets, toSpan } from "@/domain/period";
import { assigneesOf } from "@/domain/assignees";
import { toLocalDay } from "@/domain/timestamp";
import type { AnalysisSearch } from "./search";

/** 選んだ期間に対して、まだ取得していない範囲があるリポジトリ */
export type Gap = { repo: Repo; coveredFrom: string | null };

type ItemOf = { pullRequests: PullRequest; issues: Issue };

export type Analysis<K extends Kind> = {
  project: Project;
  repos: Repo[];
  first: string;
  span: Span;
  buckets: Bucket[];
  /** 担当者で絞り込んだ、すべての期間の PR か Issue */
  items: ItemOf[K][];
  classifier: Classifier;
  /** 絞り込んでいる担当者 */
  assignee: string | undefined;
};

async function loadData<K extends Kind>(projectId: string | undefined, kind: K) {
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
      items: await db
        .table<ItemOf[K], string>(kind)
        .where("repoId")
        .anyOf(project.repoIds)
        .toArray(),
      rules: await loadAiRules(db),
    },
  };
}

export function useAnalysis<K extends Kind>(kind: K) {
  const search: AnalysisSearch = useSearch({ from: "__root__" });
  const [today] = useState(() => toLocalDay(new Date()));
  const data = useLiveQuery(() => loadData(search.project, kind), [search.project, kind]);
  const { period = "3m", interval = "week", from, to, assignee } = search;

  const time = useMemo(() => {
    const { first, last } = resolveDays(period, today, { from, to });
    return { first, last, span: toSpan(first, last), buckets: toBuckets(first, last, interval) };
  }, [period, interval, from, to, today]);

  const selected = data?.selected;
  const analysis = useMemo<Analysis<K> | null>(() => {
    if (!selected) return null;
    const { project, repos, items, rules } = selected;
    return {
      project,
      repos,
      first: time.first,
      span: time.span,
      buckets: time.buckets,
      items: assignee ? items.filter((item) => assigneesOf(item).includes(assignee)) : items,
      classifier: createClassifier(rules),
      assignee,
    };
  }, [selected, time, assignee]);

  const assignees = useMemo(() => {
    const names = new Set(selected?.items.flatMap(assigneesOf));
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
