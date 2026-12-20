import chalk from "chalk";
import ora, { type Ora } from "ora";
import { formatBytes, type ConversionStatistics, type HttpMethod, type ProgressEvent } from "@specferry/core";

/** All human output goes to stderr so stdout stays clean for `--json`. */
export interface Ui {
  quiet: boolean;
  interactive: boolean;
  log(message?: string): void;
  progress(event: ProgressEvent): void;
  stop(): void;
  fail(message: string): void;
}

const METHOD_COLORS: Record<HttpMethod, (s: string) => string> = {
  GET: chalk.hex("#5BD6A0"),
  POST: chalk.hex("#D4F25C"),
  PUT: chalk.hex("#6BB6FF"),
  PATCH: chalk.hex("#C9A2FF"),
  DELETE: chalk.hex("#FF7A7A"),
  OPTIONS: chalk.gray,
  HEAD: chalk.gray,
  TRACE: chalk.gray,
};

export const accent = chalk.hex("#D4F25C");
export const dim = chalk.dim;

export function methodBadge(method: HttpMethod, pad = 7): string {
  return METHOD_COLORS[method](method.padEnd(pad));
}

export function createUi(options: { quiet?: boolean; json?: boolean }): Ui {
  const quiet = Boolean(options.quiet || options.json);
  const interactive = Boolean(process.stderr.isTTY) && !process.env.CI && !quiet;
  let spinner: Ora | undefined;

  const write = (message = "") => {
    if (!quiet) process.stderr.write(`${message}\n`);
  };

  return {
    quiet,
    interactive,
    log: write,
    progress(event) {
      if (quiet) return;
      if (!interactive) {
        if (event.status === "completed") write(`  ${chalk.green("✔")} ${event.message}`);
        return;
      }
      if (event.status === "started") {
        spinner = ora({ text: event.message, stream: process.stderr, indent: 2, color: "green" }).start();
      } else {
        if (spinner) spinner.succeed(event.message);
        else write(`  ${chalk.green("✔")} ${event.message}`);
        spinner = undefined;
      }
    },
    stop() {
      spinner?.stop();
      spinner = undefined;
    },
    fail(message) {
      if (spinner) {
        spinner.fail(message);
        spinner = undefined;
      }
    },
  };
}

export function banner(ui: Ui, version: string) {
  ui.log();
  ui.log(`  ${accent("◆")} ${chalk.bold("Specferry")} ${dim(`v${version}`)}`);
  ui.log();
}

export function methodBreakdown(stats: ConversionStatistics): string {
  const order: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD", "TRACE"];
  return order
    .filter((m) => stats.methods[m])
    .map((m) => `${METHOD_COLORS[m](m)} ${chalk.bold(String(stats.methods[m]))}`)
    .join(dim("  ·  "));
}

export function size(bytes: number): string {
  return dim(formatBytes(bytes));
}
