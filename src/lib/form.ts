/** フォームの文字の入力を、前後の空白を除いて読む */
export function textOf(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value.trim() : "";
}
