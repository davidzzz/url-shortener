import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      include: ["src/domain/**/*.ts", "src/services/**/*.ts"],
      reporter: ["text"],
      thresholds: {
        lines: 80,
      },
    },
  },
});
