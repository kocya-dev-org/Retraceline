import { type ChangeEvent, useState } from "react";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { type Backup, exportSettings, importSettings, parseBackup } from "@/db/backup";
import { db } from "@/db/schema";
import { toLocalDay } from "@/domain/timestamp";
import { useAction } from "./use-action";

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // すぐに消すと、保存を始める前に無効になるブラウザがある
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

type Loaded = { backup: Backup; replaced: string[] };

export function BackupSection() {
  const { error, pending, run } = useAction();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [message, setMessage] = useState("");

  function save() {
    setMessage("");
    run(async () => {
      const text = JSON.stringify(await exportSettings(db), null, 2);
      download(`retraceline-settings-${toLocalDay(new Date())}.json`, text);
    });
  }

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    setMessage("");
    setLoaded(null);
    if (!file) return;
    run(async () => {
      const backup = parseBackup(await file.text());
      const existing = await db.projects.bulkGet(backup.projects.map(({ id }) => id));
      const replaced = existing.flatMap((project) => (project ? [project.name] : []));
      setLoaded({ backup, replaced });
      // 同じファイルを直して選び直しても、変更として届くようにする
      input.value = "";
    });
  }

  function apply({ backup }: Loaded) {
    run(async () => {
      await importSettings(db, backup);
      setLoaded(null);
      setMessage("設定を読み込みました。PAT を登録し、プロジェクトごとに同期してください。");
    });
  }

  return (
    <Card aria-labelledby="backup-heading">
      <h2 id="backup-heading" className="text-lg font-semibold">
        設定の書き出しと読み込み
      </h2>
      <p className="mt-1 mb-4 text-sm text-muted-foreground">
        プロジェクト、リポジトリ、AI 判定ルールをファイルに保存し、別のブラウザで使えます。PAT
        と、GitHub から取得したデータは含みません。
      </p>
      <div className="flex flex-wrap items-end gap-4">
        <Button variant="outline" onClick={save} disabled={pending}>
          設定を書き出す
        </Button>
        <Field
          label="読み込むファイル"
          type="file"
          accept=".json,application/json"
          disabled={pending}
          onChange={choose}
        />
      </div>
      {loaded && (
        <div className="mt-4 rounded-md border p-4 text-sm">
          <p>
            プロジェクト {loaded.backup.projects.length} 件
            {loaded.backup.aiRules && `、AI 判定ルール ${loaded.backup.aiRules.length} 件`}
            を読み込みます。
          </p>
          {loaded.replaced.length > 0 && (
            <p className="mt-1">
              今ある「{loaded.replaced.join("」「")}
              」の設定は置き換わります。ファイルにないリポジトリは、ほかで使っていなければ、取得したデータも消えます。
            </p>
          )}
          {loaded.backup.aiRules && <p className="mt-1">今の AI 判定ルールは置き換わります。</p>}
          <div className="mt-3 flex gap-2">
            <Button onClick={() => apply(loaded)} disabled={pending}>
              読み込む
            </Button>
            <Button variant="outline" onClick={() => setLoaded(null)} disabled={pending}>
              やめる
            </Button>
          </div>
        </div>
      )}
      {message && <output className="mt-3 block text-sm">{message}</output>}
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
    </Card>
  );
}
