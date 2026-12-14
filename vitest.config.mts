import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      include: ["src/domain/**/*.ts", "src/services/**/*.ts"],
      reporter: ["text"],
      thresholds: {
        "src/domain/**/*.ts": { lines: 80 },
        "src/services/**/*.ts": { lines: 80 },
      },
    },
  },
});
