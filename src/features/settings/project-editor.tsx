import { useLiveQuery } from "dexie-react-hooks";
import { type FormEvent, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { addRepoToProject, deleteProject } from "@/db/projects";
import { db, type Project } from "@/db/schema";
import { toLocalDay } from "@/domain/timestamp";
import { fetchRepo } from "@/sync/github";
import { startSync, stopSync, useSyncStatus } from "@/sync/sync-store";
import { findToken } from "@/sync/tokens";
import { RepoRow } from "./repo-row";
import { useAction } from "./use-action";

async function addRepo(projectId: string, input: string) {
  const match = /^(?:https:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(input);
  const [, owner, name] = match ?? [];
  if (!owner || !name) throw new Error("「オーナー/リポジトリ名」の形で入力してください。");
  const token = await findToken(db, owner);
  if (!token) throw new Error(`先に ${owner} の PAT を登録してください。`);
  await addRepoToProject(db, projectId, await fetchRepo(owner, name, { token }));
}

export function ProjectEditor({ project }: { project: Project }) {
  const repos = useLiveQuery(
    async () => (await db.repos.bulkGet(project.repoIds)).filter((repo) => repo !== undefined),
    [project.repoIds],
  );
  const { projectId, progress } = useSyncStatus();
  const { error, pending, run } = useAction();
  const [today] = useState(() => toLocalDay(new Date()));
  const syncing = projectId === project.id;
  const headingId = `project-${project.id}`;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = new FormData(form).get("repo");
    if (typeof input !== "string") return;
    run(async () => {
      await addRepo(project.id, input.trim());
      form.reset();
    });
  }

  return (
    <Card aria-labelledby={headingId}>
      <div className="flex items-start justify-between gap-4">
        <h2 id={headingId} className="text-lg font-semibold">
          {project.name}
        </h2>
        <ConfirmDialog
          trigger={
            <Button variant="outline" className="h-8">
              プロジェクトを削除
            </Button>
          }
          title={`「${project.name}」を削除しますか?`}
          description="ほかのプロジェクトで使っていないリポジトリは、取得したデータも消えます。"
          confirmLabel="削除する"
          onConfirm={() => {
            if (syncing) stopSync();
            void deleteProject(db, project.id);
          }}
        />
      </div>

      {repos && repos.length > 0 && (
        <ul aria-label="リポジトリ" className="mt-4 divide-y rounded-md border">
          {repos.map((repo) => (
            <RepoRow
              key={repo.id}
              repo={repo}
              project={project}
              progress={progress[repo.id]}
              syncing={syncing}
            />
          ))}
        </ul>
      )}

      <form onSubmit={submit} className="mt-4 flex items-end gap-2">
        <Field
          label="リポジトリを追加"
          name="repo"
          required
          placeholder="オーナー/リポジトリ名"
          autoComplete="off"
          className="flex-1"
        />
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "確認中…" : "リポジトリを追加"}
        </Button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="mt-6 flex flex-wrap items-end gap-2 border-t pt-4">
        <Field
          label="取得開始日"
          type="date"
          required
          max={today}
          value={project.syncFrom}
          disabled={syncing}
          onChange={(event) => {
            const syncFrom = event.currentTarget.value;
            if (syncFrom && syncFrom <= today) void db.projects.update(project.id, { syncFrom });
          }}
        />
        {syncing ? (
          <Button variant="outline" onClick={stopSync}>
            同期を止める
          </Button>
        ) : (
          <Button
            disabled={projectId !== null || !repos || repos.length === 0}
            onClick={() => void startSync(project, repos ?? [])}
          >
            同期する
          </Button>
        )}
      </div>
    </Card>
  );
}
