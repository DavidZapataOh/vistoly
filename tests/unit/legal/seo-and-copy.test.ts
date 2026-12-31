import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const BANNED = ["1 toque", "Toca una respuesta", "Demostración", "Ejemplo ilustrativo"];

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, files);
    else if (/\.(tsx|ts)$/.test(entry)) files.push(full);
  }
  return files;
}

describe("SEO, robots, and forbidden public copy", () => {
  it("publishes a sitemap of public pages and keeps journey routes out of robots", () => {
    const map = sitemap();
    expect(map.map((row) => row.url)).toEqual([
      "https://vistoly.com/",
      "https://vistoly.com/escaner",
      "https://vistoly.com/agencias",
      "https://vistoly.com/privacidad",
      "https://vistoly.com/terminos",
    ]);
    const policy = robots();
    const rule = Array.isArray(policy.rules) ? policy.rules[0] : policy.rules;
    expect(rule?.disallow).toEqual(expect.arrayContaining(["/checkout", "/expediente", "/api/"]));
  });

  it("keeps forbidden marketing phrases out of app and component source", () => {
    const files = [...walk(path.join(ROOT, "app")), ...walk(path.join(ROOT, "components"))];
    const corpus = files.map((file) => readFileSync(file, "utf8")).join("\n");
    for (const phrase of BANNED) {
      expect(corpus).not.toContain(phrase);
    }
    expect(corpus).not.toMatch(/\d+\s*%\s*(de\s+)?aprobaci[oó]n/i);
    expect(corpus).toContain("USD 185");
    expect(corpus).toContain("YES — VISTOLY");
  });
});
