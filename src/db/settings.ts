import { defaultAiRules } from "@/domain/ai";
import type { AiRule, RetracelineDb } from "./schema";

export async function loadAiRules(db: RetracelineDb): Promise<AiRule[]> {
  return (await db.settings.get("aiRules"))?.value ?? defaultAiRules;
}

export async function saveAiRules(db: RetracelineDb, value: AiRule[]): Promise<void> {
  await db.settings.put({ key: "aiRules", value });
}

export async function resetAiRules(db: RetracelineDb): Promise<void> {
  await db.settings.delete("aiRules");
}
