import { defineConfig } from "tsup";
import { libraryConfig } from "@specly/config/tsup";

// Shared types are also consumed by the browser bundle, so target a neutral platform.
export default defineConfig(libraryConfig({ platform: "neutral" }));
