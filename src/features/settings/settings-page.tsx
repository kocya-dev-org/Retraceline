import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { deleteAllData } from "@/db/projects";
import { db } from "@/db/schema";
import { stopSync } from "@/sync/sync-store";
import { clearSessionTokens } from "@/sync/tokens";
import { ProjectSection } from "./project-section";
import { TokenSection } from "./token-section";

async function deleteEverything() {
  stopSync();
  clearSessionTokens();
  await deleteAllData(db);
}

export function SettingsPage() {
  return (
    <div className="max-w-4xl space-y-6">
      <title>設定 | Retraceline</title>
      <h1 className="text-2xl font-semibold">設定</h1>
      <TokenSection />
      <ProjectSection />
      <Card aria-labelledby="delete-heading">
        <h2 id="delete-heading" className="text-lg font-semibold">
          データの削除
        </h2>
        <p className="mt-1 mb-4 text-sm text-muted-foreground">
          このブラウザに保存した PAT、プロジェクト、取得したデータをすべて消します。GitHub
          側のデータは変わりません。
        </p>
        <ConfirmDialog
          trigger={<Button variant="destructive">すべて削除</Button>}
          title="すべてのデータを削除しますか?"
          description="PAT とプロジェクトの設定も消えます。元に戻せません。"
          confirmLabel="削除する"
          onConfirm={() => void deleteEverything()}
        />
      </Card>
    </div>
  );
}
