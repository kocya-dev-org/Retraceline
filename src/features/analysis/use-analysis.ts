import { useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  db,
  type Issue,
  type Item,
  type Kind,
  type Project,
  type PullRequest,
  type Repo,
  type Timestamp,
} from "@/db/schema";
import { loadAiRules } from "@/db/settings";
import { watch } from "@/db/watch";
import { type Classifier, createClassifier } from "@/domain/ai";
import {
  type Bucket,
  previousDays,
  resolveDays,
  type Span,
  toBuckets,
  toSpan,
} from "@/domain/period";
import { assigneesOf } from "@/domain/assignees";
import { toLocalDay } from "@/domain/timestamp";
import type { AnalysisSearch } from "./search";

/** 分析する期間に対して、まだ取得していない範囲があるリポジトリ */
export type Gap = { repo: Repo; coveredFrom: string | null };

type Items = { pullRequests: PullRequest[]; issues: Issue[] };

/** 担当者で絞り込んだすべての期間の項目は、K に応じて pullRequests と issues に入る */
export type Analysis<K extends Kind> = Pick<Items, K> & {
  project: Project;
  repos: Repo[];
  span: Span;
  buckets: Bucket[];
  /** 直前の同じ日数の期間。取得していない範囲があれば null */
  previous: Span | null;
  classifier: Classifier;
  /** 絞り込んでいる担当者 */
  assignee: string | undefined;
};

/** すべての種類を取得済みの範囲の始まり。取得していない種類があれば null */
async function coveredFrom(repoId: string, kinds: readonly Kind[]): Promise<Timestamp | null> {
  const states = await db.syncStates.bulkGet(kinds.map((kind): [string, Kind] => [repoId, kind]));
  const starts = states.map((state) => state?.coveredFrom ?? null);
  return starts.includes(null)
    ? null
    : starts.reduce((latest, start) => (latest && start && latest > start ? latest : start), null);
}

async function loadData(projectId: string | undefined, kinds: readonly Kind[]) {
  const projects = (await db.projects.toArray()).toSorted((a, b) => a.name.localeCompare(b.name));
  const project = projects.find(({ id }) => id === projectId) ?? projects[0];
  if (!project) return { projects, selected: null };
  const repos = (await db.repos.bulkGet(project.repoIds)).filter((repo) => repo !== undefined);
  const itemsOf = async <K extends Kind>(kind: K): Promise<Items[K][number][]> =>
    kinds.includes(kind)
      ? db.table<Items[K][number], string>(kind).where("repoId").anyOf(project.repoIds).toArray()
      : [];
  return {
    projects,
    selected: {
      project,
      repos,
      coverage: await Promise.all(
        repos.map(async (repo) => ({ repo, coveredFrom: await coveredFrom(repo.id, kinds) })),
      ),
      pullRequests: await itemsOf("pullRequests"),
      issues: await itemsOf("issues"),
      rules: await loadAiRules(db),
    },
  };
}

type Data = Awaited<ReturnType<typeof loadData>>;

function useData(projectId: string | undefined, kinds: readonly Kind[]): Data | undefined {
  const [result, setResult] = useState<{ data?: Data; error?: unknown }>({});
  useEffect(
    () =>
      watch(() => loadData(projectId, kinds), {
        onData: (data) => setResult({ data }),
        onError: (error) => setResult({ error }),
      }),
    [projectId, kinds],
  );
  if (result.error) throw result.error;
  return result.data;
}

export type Options<K extends Kind> = {
  /** 分析に使う項目の種類。描画のたびに新しい配列を渡さない */
  kinds: readonly K[];
  /** 前の期間とも比べる。取得済みかどうかも、前の期間から確かめる */
  compare?: boolean | undefined;
};

export function useAnalysis<K extends Kind>({ kinds, compare = false }: Options<K>) {
  const search: AnalysisSearch = useSearch({ from: "__root__" });
  const [today] = useState(() => toLocalDay(new Date()));
  const data = useData(search.project, kinds);
  const { period = "3m", interval = "week", from, to, assignee } = search;

  const time = useMemo(() => {
    const { first, last } = resolveDays(period, today, { from, to });
    const previous = previousDays(first, last);
    return {
      first,
      last,
      span: toSpan(first, last),
      buckets: toBuckets(first, last, interval),
      previous: { first: previous.first, span: toSpan(previous.first, previous.last) },
    };
  }, [period, interval, from, to, today]);

  const selected = data?.selected;
  const gapsFrom = (span: Span): Gap[] =>
    (selected?.coverage ?? []).filter(
      (state) => state.coveredFrom === null || state.coveredFrom > span.from,
    );
  const gaps = gapsFrom(time.span);
  const previousGaps = compare ? gapsFrom(time.previous.span) : [];
  const comparable = previousGaps.length === 0;

  const analysis = useMemo<Analysis<K> | null>(() => {
    if (!selected) return null;
    const { project, repos, rules } = selected;
    const filter = <T extends Item>(items: T[]) =>
      assignee ? items.filter((item) => assigneesOf(item).includes(assignee)) : items;
    return {
      project,
      repos,
      span: time.span,
      buckets: time.buckets,
      previous: comparable ? time.previous.span : null,
      pullRequests: filter(selected.pullRequests),
      issues: filter(selected.issues),
      classifier: createClassifier(rules),
      assignee,
    };
  }, [selected, time, comparable, assignee]);

  const assignees = useMemo(() => {
    const names = new Set(
      [...(selected?.pullRequests ?? []), ...(selected?.issues ?? [])].flatMap(assigneesOf),
    );
    if (assignee) names.add(assignee);
    return [...names].toSorted((a, b) => a.localeCompare(b));
  }, [selected, assignee]);

  return {
    loading: data === undefined,
    projects: data?.projects ?? [],
    analysis,
    assignees,
    // 選んだ期間がそろっていれば、前の期間の不足だけを知らせる
    coverage:
      gaps.length > 0 || comparable
        ? { gaps, first: time.first, previous: false }
        : { gaps: previousGaps, first: time.previous.first, previous: true },
    filters: { period, interval, assignee, first: time.first, last: time.last, today },
  };
}
