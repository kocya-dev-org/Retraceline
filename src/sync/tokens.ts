import type { RetracelineDb, Token } from "@/db/schema";

// 「このタブだけで使う」PAT は sessionStorage に置き、タブを閉じると消えるようにする
const PREFIX = "retraceline-token:";

export type StoredToken = Token & { sessionOnly: boolean };

function readSession(key: string): StoredToken | null {
  const value = sessionStorage.getItem(key);
  if (value === null) return null;
  const [expiresOn = "", token = ""] = value.split("|");
  return {
    owner: key.slice(PREFIX.length),
    token,
    expiresOn: expiresOn || null,
    sessionOnly: true,
  };
}

/** オーナー名は大文字小文字を区別しない */
const normalize = (owner: string) => owner.trim().toLowerCase();

export async function saveToken(db: RetracelineDb, input: StoredToken): Promise<void> {
  const owner = normalize(input.owner);
  const { token, expiresOn, sessionOnly } = input;
  await removeToken(db, owner);
  if (sessionOnly) sessionStorage.setItem(PREFIX + owner, `${expiresOn ?? ""}|${token}`);
  else await db.tokens.put({ owner, token, expiresOn });
}

export async function removeToken(db: RetracelineDb, owner: string): Promise<void> {
  sessionStorage.removeItem(PREFIX + normalize(owner));
  await db.tokens.delete(normalize(owner));
}

export async function listTokens(db: RetracelineDb): Promise<StoredToken[]> {
  const session = Object.keys(sessionStorage)
    .filter((key) => key.startsWith(PREFIX))
    .map(readSession)
    .filter((token) => token !== null);
  const stored = (await db.tokens.toArray()).map((token) => ({ ...token, sessionOnly: false }));
  return [...session, ...stored].toSorted((a, b) => a.owner.localeCompare(b.owner));
}

export async function findToken(db: RetracelineDb, owner: string): Promise<string | null> {
  const key = normalize(owner);
  return readSession(PREFIX + key)?.token ?? (await db.tokens.get(key))?.token ?? null;
}

export function clearSessionTokens(): void {
  for (const key of Object.keys(sessionStorage)) {
    if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
  }
}
