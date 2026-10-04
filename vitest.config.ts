import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: ["tests/acceptance/**/*.test.ts"],
    environment: "node",
  },
});
