import { defineConfig } from "tsup";

// The CLI bundles the workspace packages (@specferry/*) so it can be published to
// npm on its own; third-party dependencies stay external.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node20",
  platform: "node",
  clean: true,
  sourcemap: true,
  noExternal: [/^@specferry\//],
});
