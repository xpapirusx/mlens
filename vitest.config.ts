import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      reportsDirectory: "coverage/unit",
      reporter: ["text", "lcov", "html"],
      include: [
        "src/renderer/lib/command-line.ts",
        "src/renderer/lib/preset-parse.ts",
        "src/renderer/lib/object-yaml.ts",
        "src/renderer/lib/status.ts",
      ],
    },
  },
});
