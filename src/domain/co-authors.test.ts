import { expect, test } from "vitest";
import { parseCoAuthors } from "./co-authors";

test("大文字小文字や改行の違いがあっても読み取る", () => {
  const message = [
    "機能を追加",
    "",
    "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>\r",
    "co-authored-by:Copilot <223556219+Copilot@users.noreply.github.com>  ",
  ].join("\n");
  expect(parseCoAuthors(message)).toEqual([
    { name: "Claude Opus 5.6", email: "noreply@anthropic.com" },
    { name: "Copilot", email: "223556219+Copilot@users.noreply.github.com" },
  ]);
});

test("squash でまとめられた同じ共同作成者は 1 人になる", () => {
  const line = "Co-authored-by: A <a@example.com>";
  expect(parseCoAuthors(`${line}\n${line.toUpperCase()}`)).toHaveLength(1);
});

test("行の途中やメールアドレスのない記載は読み取らない", () => {
  expect(parseCoAuthors("see Co-authored-by: A <a@example.com>\nCo-authored-by: B")).toEqual([]);
});
