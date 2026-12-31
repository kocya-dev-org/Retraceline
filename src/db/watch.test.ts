import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createProject } from "./projects";
import { RetracelineDb } from "./schema";
import { watch } from "./watch";

let db: RetracelineDb;
beforeEach(() => {
  db = new RetracelineDb(crypto.randomUUID());
});
afterEach(() => db.delete());

const sleep = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
const slowCount = async () => {
  const count = await db.projects.count();
  await sleep(40);
  return count;
};
const onError = (error: unknown) => {
  throw error;
};

test("読み込みより短い間隔で書き込みが続いても、結果を渡し続ける", async () => {
  const results: number[] = [];
  const stop = watch(slowCount, { onData: (count) => results.push(count), onError });
  for (let index = 0; index < 30; index += 1) {
    await createProject(db, `${index}`);
    await sleep(10);
  }
  expect(results.length).toBeGreaterThan(1);
  // 書き込みが終わった後に、最後の状態まで追いつく
  await vi.waitFor(() => expect(results.at(-1)).toBe(30));
  stop();
});

test("変化があったときだけ読み直し、止めた後は渡さない", async () => {
  const load = vi.fn<() => Promise<number>>(() => db.projects.count());
  const onData = vi.fn<(count: number) => void>();
  const stop = watch(load, { onData, onError });
  await vi.waitFor(() => expect(onData).toHaveBeenLastCalledWith(0));
  // 前のテストの後片付けの通知が遅れて届くことがあるため、落ち着いてから数える
  await sleep(50);
  load.mockClear();
  await sleep(50);
  expect(load).not.toHaveBeenCalled();
  await createProject(db, "アプリ");
  await vi.waitFor(() => expect(onData).toHaveBeenLastCalledWith(1));
  stop();
  await createProject(db, "別のアプリ");
  await sleep(50);
  expect(onData).toHaveBeenLastCalledWith(1);
});
