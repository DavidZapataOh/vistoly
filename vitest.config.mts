import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary", "html"],
      reportsDirectory: "coverage",
      include: ["lib/**/*.ts", "app/api/**/*.ts", "app/a/**/*.ts", "app/auth/**/*.ts"],
      exclude: ["**/*.d.ts", "lib/db/types.ts"],
    },
  },
  resolve: {
    alias: {
      "@": root,
    },
  },
});
