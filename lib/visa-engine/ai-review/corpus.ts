import { readFileSync } from "node:fs";
import path from "node:path";

let cached: string | null = null;

export function loadNineFamCorpus(): string {
  if (cached) return cached;
  const filePath = path.join(process.cwd(), "lib/visa-engine/ai-review/corpus/9fam-402.2.md");
  cached = readFileSync(filePath, "utf8");
  return cached;
}

export function resetNineFamCorpusCache(): void {
  cached = null;
}
