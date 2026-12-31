import { useLiveQuery } from "dexie-react-hooks";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { db } from "@/db/schema";
import { toLocalDay } from "@/domain/timestamp";
import { fetchViewer } from "@/sync/github";
import { listTokens, removeToken, saveToken } from "@/sync/tokens";
import { useAction } from "./use-action";

const NEW_TOKEN_URL = "https://github.com/settings/personal-access-tokens/new";

function textOf(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export function TokenSection() {
  // sessionStorage の変化は useLiveQuery に伝わらないため、保存と削除のたびに読み直す
  const [revision, setRevision] = useState(0);
  const tokens = useLiveQuery(() => listTokens(db), [revision]);
  const { error, pending, run } = useAction();
  const [today] = useState(() => toLocalDay(new Date()));

  const registration = useRef<AbortController | null>(null);
  useEffect(() => () => registration.current?.abort(), []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const token = textOf(data, "token");
    const { signal } = (registration.current = new AbortController());
    run(async () => {
      await fetchViewer({ token, signal });
      signal.throwIfAborted();
      await saveToken(db, {
        owner: textOf(data, "owner"),
        token,
        expiresOn: textOf(data, "expiresOn") || null,
        sessionOnly: data.has("sessionOnly"),
      });
      form.reset();
      setRevision((value) => value + 1);
    });
  }

  async function remove(owner: string) {
    await removeToken(db, owner);
    setRevision((value) => value + 1);
  }

  return (
    <Card aria-labelledby="token-heading">
      <h2 id="token-heading" className="text-lg font-semibold">
        PAT
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        リポジトリのオーナー(ユーザーまたは organization)ごとに1つ登録します。
        <a className="underline" href={NEW_TOKEN_URL} target="_blank" rel="noreferrer">
          fine-grained PAT を作成
        </a>
        し、対象のリポジトリだけを選んで、Pull requests、Issues、Contents
        の読み取り権限を付けてください。有効期限は90日以内を勧めます。
      </p>
      <p className="mt-2 text-sm text-muted-foreground">
        PAT は暗号化せずにこのブラウザへ保存し、GitHub 以外には送りません。共有の PC
        では「このタブだけで使う」を選んでください。
      </p>

      {tokens && tokens.length > 0 && (
        <ul aria-label="登録済みの PAT" className="mt-4 divide-y rounded-md border">
          {tokens.map(({ owner, expiresOn, sessionOnly }) => (
            <li
              key={`${owner}:${sessionOnly}`}
              className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-sm"
            >
              <span className="font-medium">{owner}</span>
              <span className="text-muted-foreground">
                {sessionOnly ? "このタブだけ" : "このブラウザに保存"}
              </span>
              {expiresOn && (
                <span className={expiresOn < today ? "text-destructive" : "text-muted-foreground"}>
                  {expiresOn < today ? `${expiresOn} に期限切れ` : `${expiresOn} まで有効`}
                </span>
              )}
              <Button
                variant="outline"
                className="ml-auto h-8"
                aria-label={`${owner} の PAT を削除`}
                onClick={() => void remove(owner)}
              >
                削除
              </Button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={submit} className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="オーナー" name="owner" required placeholder="octocat" autoComplete="off" />
        <Field label="有効期限(任意)" name="expiresOn" type="date" />
        <Field
          label="PAT"
          name="token"
          type="password"
          required
          autoComplete="off"
          className="sm:col-span-2"
        />
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="sessionOnly" className="size-4" />
          このタブだけで使う(タブを閉じると消えます)
        </label>
        {error && (
          <p role="alert" className="text-sm text-destructive sm:col-span-2">
            {error}
          </p>
        )}
        <Button type="submit" disabled={pending} className="justify-self-start">
          {pending ? "確認中…" : "PAT を登録"}
        </Button>
      </form>
    </Card>
  );
}
