import { useSyncExternalStore } from "react";
import type { Project, Repo } from "@/db/schema";
import { db } from "@/db/schema";
import { type RepoProgress, syncProject } from "./sync";

type SyncStatus = {
  /** 同期中のプロジェクト */
  projectId: string | null;
  progress: Readonly<Record<string, RepoProgress>>;
};

// 画面を移っても同期が続くよう、状態を画面の外に置く
let status: SyncStatus = { projectId: null, progress: {} };
let controller: AbortController | null = null;
const listeners = new Set<() => void>();

function update(next: Partial<SyncStatus>) {
  status = { ...status, ...next };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(subscribe, () => status);
}

export async function startSync(project: Project, repos: Repo[]): Promise<void> {
  if (controller) return;
  controller = new AbortController();
  update({ projectId: project.id, progress: {} });
  try {
    await syncProject(db, project, repos, {
      signal: controller.signal,
      onProgress: (repoId, progress) =>
        update({ progress: { ...status.progress, [repoId]: progress } }),
    });
  } finally {
    controller = null;
    update({ projectId: null });
  }
}

export function stopSync(): void {
  controller?.abort();
}
