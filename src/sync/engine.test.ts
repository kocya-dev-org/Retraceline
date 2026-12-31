import "fake-indexeddb/auto";
import { expect, test } from "vitest";
import { RetracelineDb } from "@/db/schema";
import { beginJob, savePage } from "./engine";

// 同期の手順全体は formal/replay.test.ts で確かめる

test("空のまま同期した後に開始日を進めても、取得済みの範囲に抜けができない", async () => {
  const db = new RetracelineDb("empty");
  await db.repos.add({ id: "R", owner: "o", name: "n", defaultBranch: "main" });
  const empty = { items: [], endCursor: null, hasNextPage: false };
  const first = await beginJob(db, "R", "issues", "2026-01-01T00:00:00Z");
  await savePage(db, "R", "issues", first?.id ?? "", empty);
  expect(await savePage(db, "R", "issues", first?.id ?? "", empty)).toBe("completed");

  const later = await beginJob(db, "R", "issues", "2026-02-01T00:00:00Z");
  expect(later?.lower).toBe("2026-01-01T00:00:00Z");
  await db.delete();
});
