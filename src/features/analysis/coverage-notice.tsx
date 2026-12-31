import { Button } from "@/components/ui/button";
import { db, type Project, type Repo } from "@/db/schema";
import { toLocalDay } from "@/domain/timestamp";
import { startSync, useSyncStatus } from "@/sync/sync-store";
import type { Gap } from "./use-analysis";

type Props = {
  project: Project;
  repos: Repo[];
  gaps: Gap[];
  /** 取得したい範囲の最初の日 */
  first: string;
  /** 足りないのは、比べる前の期間だけ */
  previous: boolean;
};

/** 選んだ期間に取得していない範囲があることを知らせ、その場で取得できるようにする */
export function CoverageNotice({ project, repos, gaps, first, previous }: Props) {
  const { projectId, progress } = useSyncStatus();
  const syncing = projectId === project.id;
  const errors = repos.flatMap((repo) => {
    const current = progress[repo.id];
    return current?.status === "error" ? [`${repo.owner}/${repo.name}: ${current.message}`] : [];
  });
  if (gaps.length === 0) return null;

  async function fetchMore() {
    const syncFrom = first < project.syncFrom ? first : project.syncFrom;
    await db.projects.update(project.id, { syncFrom });
    await startSync({ ...project, syncFrom }, repos);
  }

  return (
    <div className="mb-6 rounded-lg border p-4 text-sm">
      <p className="font-medium">
        {previous
          ? "前の期間の一部をまだ取得していないため、変化を表示していません。"
          : "選んだ期間の一部は、まだ取得していません。"}
      </p>
      <ul className="mt-1 text-muted-foreground">
        {gaps.map(({ repo, coveredFrom }) => (
          <li key={repo.id}>
            {repo.owner}/{repo.name}:{" "}
            {coveredFrom ? `${toLocalDay(new Date(coveredFrom))} 以降だけ取得済み` : "未取得"}
          </li>
        ))}
      </ul>
      <Button
        variant="outline"
        className="mt-3"
        disabled={projectId !== null}
        onClick={() => void fetchMore()}
      >
        {syncing ? "取得中…" : "追加で取得"}
      </Button>
      {errors.map((message) => (
        <p key={message} role="alert" className="mt-2 text-destructive">
          {message}
        </p>
      ))}
    </div>
  );
}
