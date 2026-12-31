import type { CommitPerson } from "@/db/schema";

// 名前に < を許さず、長い空白でも照合が 1 回の走査で終わるようにする
const trailer = /^co-authored-by:([^<]*)<([^<>\s]+)>\s*$/i;

/** コミットメッセージの Co-Authored-By 行を読み取る。同じメールアドレスは 1 人とみなす */
export function parseCoAuthors(message: string): CommitPerson[] {
  const people = new Map<string, CommitPerson>();
  for (const line of message.split("\n")) {
    const [, name = "", email = ""] = trailer.exec(line) ?? [];
    const key = email.toLowerCase();
    if (key && !people.has(key)) people.set(key, { name: name.trim(), email });
  }
  return [...people.values()];
}
