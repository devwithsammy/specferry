import { defineConfig } from "tsup";

// Bundle the workspace packages so `dist/server.js` runs with production deps only.
export default defineConfig({
  entry: ["src/server.ts"],
  format: ["esm"],
  target: "node20",
  platform: "node",
  clean: true,
  sourcemap: true,
  noExternal: [/^@specferry\//],
});
