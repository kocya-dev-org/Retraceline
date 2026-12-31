import { useLiveQuery } from "dexie-react-hooks";
import type { FormEvent } from "react";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { db } from "@/db/schema";
import { loadAiRules, resetAiRules, saveAiRules } from "@/db/settings";
import { normalizeAccount } from "@/domain/ai";
import { textOf } from "@/lib/form";
import { useAction } from "./use-action";

export function AiRulesSection() {
  const rules = useLiveQuery(() => loadAiRules(db));
  const { error, pending, run } = useAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const tool = textOf(data, "tool");
    const value = textOf(data, "value");
    run(async () => {
      if (!tool || !value) throw new Error("ツール名と、ログイン名かメールを入力してください。");
      await db.transaction("rw", db.settings, async () => {
        const current = await loadAiRules(db);
        const key = normalizeAccount(value);
        if (current.some((rule) => normalizeAccount(rule.value) === key)) {
          throw new Error(`${value} は登録済みです。`);
        }
        await saveAiRules(db, [...current, { tool, value }]);
      });
      form.reset();
    });
  }

  function remove(value: string) {
    run(() =>
      db.transaction("rw", db.settings, async () => {
        const current = await loadAiRules(db);
        await saveAiRules(
          db,
          current.filter((rule) => rule.value !== value),
        );
      }),
    );
  }

  return (
    <Card aria-labelledby="ai-rules-heading">
      <h2 id="ai-rules-heading" className="text-lg font-semibold">
        AI 判定ルール
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        PR の作成者、コミットの作成者、Co-Authored-By のどれかが一致した PR
        を「AI協業」とします。変更は、取得済みのデータにもすぐ反映されます。
      </p>
      <ul aria-label="AI 判定ルール" className="mt-4 divide-y rounded-md border text-sm">
        {rules?.map(({ tool, value }) => (
          <li key={value} className="flex flex-wrap items-center gap-x-4 px-3 py-2">
            <span className="font-medium">{tool}</span>
            <span className="text-muted-foreground">{value}</span>
            <Button
              variant="outline"
              className="ml-auto h-8"
              aria-label={`${value} を削除`}
              onClick={() => remove(value)}
            >
              削除
            </Button>
          </li>
        ))}
      </ul>
      <form onSubmit={submit} className="mt-4 flex flex-wrap items-end gap-2">
        <Field label="ツール名" name="tool" required autoComplete="off" />
        <Field
          label="ログイン名またはメール"
          name="value"
          required
          autoComplete="off"
          className="min-w-56 flex-1"
        />
        <Button type="submit" variant="outline" disabled={pending}>
          ルールを追加
        </Button>
        <Button variant="outline" type="button" onClick={() => run(() => resetAiRules(db))}>
          既定に戻す
        </Button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </Card>
  );
}
