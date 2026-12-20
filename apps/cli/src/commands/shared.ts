import chalk from "chalk";
import type { ConversionWarning } from "@specferry/core";
import { dim, type Ui } from "../lib/ui";

export function printWarnings(ui: Ui, warnings: ConversionWarning[], limit = 6) {
  if (!warnings.length) return;
  ui.log();
  ui.log(`  ${chalk.yellow("!")} ${chalk.bold(`${warnings.length} warning${warnings.length === 1 ? "" : "s"}`)}`);
  for (const warning of warnings.slice(0, limit)) ui.log(`    ${dim("·")} ${warning.message}`);
  if (warnings.length > limit) ui.log(`    ${dim(`… and ${warnings.length - limit} more (use --json to see all)`)}`);
}
