import type { CommitPerson } from "@/db/schema";

const trailer = /^co-authored-by:\s*(.*?)\s*<([^<>\s]+)>\s*$/gim;

/** コミットメッセージの Co-Authored-By 行を読み取る。同じメールアドレスは 1 人とみなす */
export function parseCoAuthors(message: string): CommitPerson[] {
  const people = new Map<string, CommitPerson>();
  for (const [, name = "", email = ""] of message.matchAll(trailer)) {
    const key = email.toLowerCase();
    if (!people.has(key)) people.set(key, { name, email });
  }
  return [...people.values()];
}
