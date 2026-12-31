// モデルの検査。手順は spec/sync.md を参照
import { spawnSync } from "node:child_process";

function quint(...args) {
  console.log(`\n> quint ${args.join(" ")}`);
  const { status, stdout, stderr } = spawnSync("npx", ["quint", ...args], {
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  const output = stdout + stderr;
  if (status !== 0) {
    console.error(output);
    process.exit(status ?? 1);
  }
  return output;
}

console.log(quint("test", "--backend=typescript", "--max-samples=1", "formal/sync_test.qnt"));

for (const model of [
  "formal/sync_mc.qnt",
  "formal/sync_updates_mc.qnt",
  "formal/sync_empty_mc.qnt",
]) {
  const output = quint("verify", "--backend=tlc", "--search-observations", model);
  // 途中で打ち切られた検査を成功と見なさないよう、調べ残しがないことも確かめる
  const states = output.match(/([\d,]+) distinct states found, 0 states left on queue/);
  if (!states) {
    console.error(output);
    console.error(`${model}: 全状態を調べ終えていません`);
    process.exit(1);
  }
  console.log(`${model}: ${states[1]} 状態のすべてで成立`);
  console.log(
    output
      .split("\n")
      .filter((line) => /observ|\[ok\]/i.test(line))
      .join("\n"),
  );
}
