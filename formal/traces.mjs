// 実装で再生する手順を、モデルから作る。PR が無関係に失敗しないよう、乱数の種を固定する
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";

const directory = "formal/traces";
rmSync(directory, { recursive: true, force: true });
mkdirSync(directory, { recursive: true });

// step は削除と取り直しを含むすべての遷移、syncStep は同期の完了まで進みやすい遷移
for (const [model, step] of [
  ["sync_mc", "step"],
  ["sync_mc", "syncStep"],
  ["sync_empty_mc", "syncStep"],
]) {
  const { status } = spawnSync(
    "npx",
    [
      "quint",
      "run",
      "--backend=typescript",
      "--mbt",
      "--seed=1",
      "--verbosity=1",
      `--step=${step}`,
      "--max-steps=30",
      "--max-samples=100",
      "--n-traces=100",
      `--out-itf=${directory}/${model}-${step}-{seq}.itf.json`,
      `formal/${model}.qnt`,
    ],
    { stdio: "inherit" },
  );
  if (status !== 0) process.exit(status ?? 1);
}
