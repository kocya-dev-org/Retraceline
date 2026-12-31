import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { Kind } from "@/db/schema";
import { CoverageNotice } from "./coverage-notice";
import { FilterBar } from "./filter-bar";
import { type Analysis, useAnalysis } from "./use-analysis";

type Props<K extends Kind> = {
  title: string;
  kind: K;
  children: (analysis: Analysis<K>) => ReactNode;
};

function Empty({ message }: { message: string }) {
  return (
    <div className="rounded-lg border border-dashed p-6 text-sm">
      <p className="mb-4 text-muted-foreground">{message}</p>
      <Button asChild>
        <Link to="/settings" search>
          設定を開く
        </Link>
      </Button>
    </div>
  );
}

/** 分析画面の共通部分。条件、取得状況、データがないときの案内を出す */
export function AnalysisPage<K extends Kind>({ title, kind, children }: Props<K>) {
  const { loading, projects, analysis, assignees, gaps, filters } = useAnalysis(kind);
  return (
    <div className="max-w-6xl">
      <title>{`${title} | Retraceline`}</title>
      <h1 className="mb-4 text-2xl font-semibold">{title}</h1>
      {!loading && !analysis && (
        <Empty message="プロジェクトがありません。設定画面で作成し、リポジトリを追加してください。" />
      )}
      {analysis && (
        <>
          <FilterBar
            projects={projects}
            projectId={analysis.project.id}
            assignees={assignees}
            filters={filters}
          />
          {analysis.repos.length === 0 ? (
            <Empty message="このプロジェクトにはリポジトリがありません。設定画面で追加してください。" />
          ) : (
            <>
              <CoverageNotice
                project={analysis.project}
                repos={analysis.repos}
                first={analysis.first}
                gaps={gaps}
              />
              <div className="space-y-6">{children(analysis)}</div>
            </>
          )}
        </>
      )}
    </div>
  );
}
