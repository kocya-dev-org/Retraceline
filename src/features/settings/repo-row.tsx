import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { removeRepoFromProject } from "@/db/projects";
import { db, type Kind, kinds, type Project, type Repo } from "@/db/schema";
import { toLocalDay } from "@/domain/timestamp";
import { resetRepo } from "@/sync/engine";
import type { RepoProgress } from "@/sync/sync";

const kindLabels: Record<Kind, string> = { pullRequests: "PR", issues: "Issue" };

function progressText(progress: RepoProgress): string {
  switch (progress.status) {
    case "waiting":
      return "順番を待っています";
    case "running": {
      const { kind, saved, waitUntil } = progress;
      if (waitUntil) {
        return `GitHub の利用上限に達したため、${waitUntil.toLocaleTimeString("ja-JP")} まで待っています`;
      }
      return `${kindLabels[kind]} を取得中(${saved} 件)`;
    }
    case "done":
      return "同期が完了しました";
    case "stopped":
      return "同期を止めました。次は続きから再開します";
    case "discarded":
      return "同期中にデータが消されたため、止めました。もう一度同期してください";
    case "busy":
      return "別のタブで同期中です";
    default:
      return progress.message;
  }
}

type BranchFieldProps = { saved: string; fallback: string; onSave: (branch: string) => void };

/** ほかのタブで変わった値を表示に反映する。入力中の内容は消さない */
function BranchField({ saved, fallback, onSave }: BranchFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Field
      label="デプロイ対象のブランチ"
      className="max-w-xs"
      value={draft ?? saved}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={() => {
        if (draft !== null) onSave(draft.trim() || fallback);
        setDraft(null);
      }}
    />
  );
}

type Props = {
  repo: Repo;
  project: Project;
  progress: RepoProgress | undefined;
  syncing: boolean;
};

export function RepoRow({ repo, project, progress, syncing }: Props) {
  const summary = useLiveQuery(async () => {
    const states = await db.syncStates.where({ repoId: repo.id }).toArray();
    const completed = states.filter((state) => state.completedAt !== null && state.coveredFrom);
    return {
      pullRequests: await db.pullRequests.where({ repoId: repo.id }).count(),
      issues: await db.issues.where({ repoId: repo.id }).count(),
      paused: states.some((state) => state.job !== null),
      // 両方がそろって初めて「取得済み」と示す。範囲も狭いほうに合わせる
      covered:
        completed.length === kinds.length
          ? completed
              .map((state) => state.coveredFrom ?? "")
              .toSorted()
              .at(-1)
          : undefined,
      completedAt: completed
        .map((state) => state.completedAt ?? "")
        .toSorted()
        .at(0),
    };
  }, [repo.id]);
  const name = `${repo.owner}/${repo.name}`;

  return (
    <li aria-label={name} className="space-y-3 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <a
          className="mr-auto font-medium hover:underline"
          href={`https://github.com/${name}`}
          target="_blank"
          rel="noreferrer"
        >
          {name}
        </a>
        <ConfirmDialog
          trigger={
            <Button variant="outline" className="h-8" disabled={syncing}>
              取り直す
            </Button>
          }
          title={`${name} を取り直しますか?`}
          description="取得したデータを消します。次に同期すると、最初から取得します。"
          confirmLabel="データを消す"
          onConfirm={() => void resetRepo(db, repo.id)}
        />
        <Button
          variant="outline"
          className="h-8"
          aria-label={`${name} を外す`}
          onClick={() => void removeRepoFromProject(db, project.id, repo.id)}
        >
          外す
        </Button>
      </div>
      {summary && (
        <p className="text-muted-foreground">
          PR {summary.pullRequests} 件、Issue {summary.issues} 件。
          {summary.covered && summary.completedAt
            ? `${toLocalDay(new Date(summary.covered))} 以降を取得済み(${new Date(summary.completedAt).toLocaleString("ja-JP")} 時点)。`
            : "まだ取得し終えていません。"}
          {summary.paused && !syncing && "途中の同期があります。"}
        </p>
      )}
      {progress && (
        <p
          role={progress.status === "error" ? "alert" : "status"}
          className={progress.status === "error" ? "text-destructive" : undefined}
        >
          {progressText(progress)}
        </p>
      )}
      <BranchField
        saved={project.deployBranches[repo.id] ?? repo.defaultBranch}
        fallback={repo.defaultBranch}
        onSave={(branch) =>
          void db.projects.update(project.id, { [`deployBranches.${repo.id}`]: branch })
        }
      />
    </li>
  );
}
