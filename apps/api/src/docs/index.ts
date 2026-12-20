import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Router } from "express";
import swaggerJsdoc from "swagger-jsdoc";
import swaggerUi from "swagger-ui-express";
import { SPECFERRY_VERSION } from "@specferry/core";

/**
 * Finds the API package root (the folder holding package.json) so the doc
 * sources resolve the same way from `src/docs` (dev, tests) and from the
 * bundled `dist/server.js` (production).
 */
function packageRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(dir, "package.json"))) {
    const parent = dirname(dir);
    if (parent === dir) throw new Error("Could not locate the @specferry/api package root");
    dir = parent;
  }
  return dir;
}

const root = packageRoot();

export const swaggerOptions: swaggerJsdoc.Options = {
  definition: {
    openapi: "3.0.3",
    info: {
      title: "Specferry API",
      version: SPECFERRY_VERSION,
      description: [
        "Turns Swagger 2.0 and OpenAPI 3.x specifications into importable **Postman** and **Bruno** collections.",
        "",
        "**Typical flow:** `discover` a URL, `analyze` it, `preview` the selection, then `generate` the file.",
        "Loaded specs are cached briefly, so these steps only fetch the remote document once.",
        "",
        "Errors always use the envelope `{ \"error\": { \"code\", \"message\", \"hint?\", \"details?\", \"requestId?\" } }`.",
        "",
        "The hosted API refuses private, loopback and link-local addresses (SSRF protection). Use the Specferry CLI for specs on `localhost`.",
      ].join("\n"),
    },
    servers: [{ url: "/api/v1" }],
    tags: [
      { name: "System", description: "Service status" },
      { name: "Specifications", description: "Locate, load and analyse API specifications" },
      { name: "Collections", description: "Preview and generate Postman / Bruno collections" },
    ],
  },
  apis: [join(root, "src/routes/*.ts"), join(root, "src/docs/*.yaml")].map((p) => p.replace(/\\/g, "/")),
};

export const swaggerSpec = swaggerJsdoc(swaggerOptions);

/** Swagger UI. Mount at `/api/docs`. */
export function createDocsRouter(): Router {
  const router = Router();
  router.use("/", swaggerUi.serve, swaggerUi.setup(swaggerSpec, { customSiteTitle: "Specferry API docs" }));
  return router;
}
