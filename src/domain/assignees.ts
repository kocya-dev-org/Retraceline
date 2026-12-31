import type { Item } from "@/db/schema";

export const UNKNOWN = "(不明)";
export const UNASSIGNED = "担当者なし";

/** 担当者がいなければ、PR は作成者を担当者とみなし、Issue は「担当者なし」とする */
export function assigneesOf(item: Item): string[] {
  if (item.assignees.length > 0) return item.assignees.map(({ login }) => login);
  return ["reviews" in item ? (item.author?.login ?? UNKNOWN) : UNASSIGNED];
}

export function groupByAssignee<T extends Item>(items: readonly T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    for (const name of assigneesOf(item)) {
      const group = groups.get(name);
      if (group) group.push(item);
      else groups.set(name, [item]);
    }
  }
  return groups;
}
