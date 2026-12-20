import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Tests run against package sources directly, so no build step is needed.
export default defineConfig({
  resolve: {
    alias: {
      "@specferry/shared": r("./packages/shared/src/index.ts"),
      "@specferry/openapi": r("./packages/openapi/src/index.ts"),
      "@specferry/generator-postman": r("./packages/generators/postman/src/index.ts"),
      "@specferry/generator-bruno": r("./packages/generators/bruno/src/index.ts"),
      "@specferry/core": r("./packages/core/src/index.ts"),
    },
  },
  test: {
    include: ["packages/**/test/**/*.test.ts", "apps/api/test/**/*.test.ts", "apps/cli/test/**/*.test.ts"],
    environment: "node",
    testTimeout: 20000,
  },
});
