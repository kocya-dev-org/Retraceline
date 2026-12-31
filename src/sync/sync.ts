import type { Kind, Project, Repo, RetracelineDb } from "@/db/schema";
import { kinds } from "@/db/schema";
import { startOfLocalDay } from "@/domain/timestamp";
import { beginJob, savePage } from "./engine";
import { fetchPage } from "./github";
import { findToken } from "./tokens";

export type RepoProgress =
  | { status: "waiting" | "done" | "stopped" | "busy" }
  | { status: "running"; kind: Kind; saved: number; waitUntil: Date | null }
  | { status: "error"; message: string };

type Options = {
  signal: AbortSignal;
  onProgress: (repoId: string, progress: RepoProgress) => void;
};

async function syncKind(
  db: RetracelineDb,
  repo: Repo,
  kind: Kind,
  project: Project,
  token: string,
  { signal, onProgress }: Options,
) {
  const from = startOfLocalDay(project.syncFrom);
  let saved = 0;
  let waitUntil: Date | null = null;
  const report = () => onProgress(repo.id, { status: "running", kind, saved, waitUntil });
  report();
  for (;;) {
    let job = await beginJob(db, repo.id, kind, from);
    // 途中だった同期の再開では、今の開始日まで届かないことがある。その場合はもう一度行う
    const resumedShort = job !== null && job.from > from;
    while (job) {
      const page = await fetchPage(repo.id, kind, job, {
        token,
        signal,
        onWait: (until) => {
          waitUntil = until;
          report();
        },
      });
      signal.throwIfAborted();
      job = await savePage(db, repo.id, kind, job.id, page);
      saved += page.items.length;
      waitUntil = null;
      report();
    }
    if (!resumedShort) return;
  }
}

async function syncRepo(db: RetracelineDb, repo: Repo, project: Project, options: Options) {
  const { signal, onProgress } = options;
  try {
    const token = await findToken(db, repo.owner);
    if (!token) {
      onProgress(repo.id, {
        status: "error",
        message: `${repo.owner} の PAT を登録してください。`,
      });
      return;
    }
    // SY-I05 同じリポジトリを同期するタブを 1 つに限る。タブが閉じるとブラウザがロックを解放する
    await navigator.locks.request(
      `retraceline-sync:${repo.id}`,
      { ifAvailable: true },
      async (lock) => {
        if (!lock) {
          onProgress(repo.id, { status: "busy" });
          return;
        }
        for (const kind of kinds) await syncKind(db, repo, kind, project, token, options);
        onProgress(repo.id, { status: "done" });
      },
    );
  } catch (error) {
    if (signal.aborted) {
      onProgress(repo.id, { status: "stopped" });
      return;
    }
    onProgress(repo.id, {
      status: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

/** プロジェクトのリポジトリを順に同期する。1 つが失敗しても残りは続ける */
export async function syncProject(
  db: RetracelineDb,
  project: Project,
  repos: Repo[],
  options: Options,
): Promise<void> {
  for (const repo of repos) options.onProgress(repo.id, { status: "waiting" });
  for (const repo of repos) await syncRepo(db, repo, project, options);
}
