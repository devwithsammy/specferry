// Shared tsup preset for Specferry library packages.
// Each library ships ESM + CJS builds with type declarations so it can be
// consumed from any Node.js project (scripts, VS Code extensions, servers).
export function libraryConfig(overrides = {}) {
  return {
    entry: ["src/index.ts"],
    format: ["esm", "cjs"],
    dts: true,
    sourcemap: true,
    clean: true,
    target: "node20",
    platform: "node",
    splitting: false,
    treeshake: true,
    ...overrides,
  };
}
