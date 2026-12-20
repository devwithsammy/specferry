import { createApp } from "./app";
import { loadEnv } from "./config/env";
import { createLogger } from "./lib/logger";

const env = loadEnv();
const logger = createLogger(env);
const app = createApp({ env, logger });

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, corsOrigins: env.corsOrigins, allowPrivateNetworks: env.ALLOW_PRIVATE_NETWORKS }, "Specferry API listening");
  if (env.ALLOW_PRIVATE_NETWORKS) logger.warn("ALLOW_PRIVATE_NETWORKS is enabled: SSRF protection is relaxed. Never enable this on a public deployment.");
});

// Bound slow clients; conversions finish well within this window.
server.requestTimeout = 60_000;
server.headersTimeout = 20_000;

function shutdown(signal: string) {
  logger.info({ signal }, "Shutting down");
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => logger.error({ err: reason }, "Unhandled rejection"));
